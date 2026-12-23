import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { ACCESS_COOKIE, accessPath, completedPath, loginContext, loginDestination } from "../auth-return";
import {
  cancelLogin,
  consumeLogin,
  finishPasswordLogin,
  pendingLogin,
  returnToPage,
  socialLoginUrl,
} from "../social-login";

const user = crypto.randomUUID();
const target = crypto.randomUUID();
const origin = "https://agenda.test";
const contextOf = (path: string) => loginContext(new URL(path, origin).searchParams);
const next = "/?fecha=2026-12-19&zone=San+Telmo&fuente=grupo#planes";
let redirectedTo = "";

beforeEach(() => {
  const storage = new Map<string, string>();
  const location = Object.assign(new URL(next, origin), {
    replace: (url: string) => { redirectedTo = url; },
  });
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: { location, scrollY: 537 } },
    document: { configurable: true, value: { cookie: "" } },
    localStorage: { configurable: true, value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    } },
  });
});

test("solo permite navegación interna y elimina avisos de éxito falsos", () => {
  for (const value of [
    "//otro.test", "https://otro.test", "/\\otro.test", "/\n/otro.test", "/%2Fotro.test",
    "/a/..//otro.test", "/a/../auth/login", "/auth/callback", "/onboarding", "/backend/profiles",
  ]) assert.equal(loginDestination(value), "/");
  assert.equal(loginDestination("/a/ana?done=follow&pending=1&target=abc&zone=sur"), "/a/ana?zone=sur");
  for (const value of ["/events/new?date=2026-12-19", `/invitacion/${target}`, `/events/${target}/edit`]) {
    assert.equal(loginDestination(value), value);
  }
});

test("correo, registro, Google y reintento conservan una referencia, no una orden", () => {
  const url = socialLoginUrl("save", target, "Clase de danza");
  assert.equal(url.includes(target), false);
  assert.equal(url.includes("danza"), false);
  const context = contextOf(url);
  assert.equal(context.next, next);
  assert.equal(pendingLogin(context)?.scroll, 537);
  assert.equal(pendingLogin(context)?.label, "Clase de danza");
  for (const path of ["/auth/check-email", "/auth/callback", "/auth/login", "/onboarding"] as const) {
    assert.deepEqual(contextOf(accessPath(path, context)), context);
  }
});

test("una URL por sí sola no autoriza acciones, incluso con un UUID válido", async () => {
  const forged = contextOf(`/auth/login?flow=${crypto.randomUUID()}&intent=follow&target=${target}`);
  finishPasswordLogin(forged, user);
  assert.equal(await consumeLogin(forged, user), null);
  const context = contextOf(socialLoginUrl("save", target));
  assert.equal(await consumeLogin(context, user), null);
  finishPasswordLogin(context, user);
  assert.equal(await consumeLogin({ ...context, next: "/a/otro" }, user), null);
  assert.equal(await consumeLogin(context, crypto.randomUUID()), null);
});

test("la contraseña autoriza una sola vez y nunca cambia el objeto elegido", async () => {
  const context = contextOf(socialLoginUrl("save", target) + `&intent=follow&target=${user}`);
  finishPasswordLogin(context, user);
  assert.deepEqual(contextOf(redirectedTo), context);
  const results = await Promise.all([consumeLogin(context, user), consumeLogin(context, user)]);
  assert.equal(results.filter(Boolean).length, 1);
  const action = results.find(Boolean);
  assert.equal(action?.intent, "save");
  assert.equal(action.target, target);
  assert.equal(pendingLogin(context), null);
});

test("el comprobante del callback permite confirmar el seguimiento desde otra pestaña", async () => {
  const context = contextOf(socialLoginUrl("follow", target, "Ana"));
  const callback = contextOf(accessPath("/auth/callback", context));
  document.cookie = `otra=1; ${ACCESS_COOKIE}=${user}.${callback.flow}`;
  const action = await consumeLogin(contextOf(accessPath("/onboarding", callback)), user);
  assert.equal(action?.intent, "follow");
  assert.equal(action.target, target);
  assert.equal(await consumeLogin(context, user), null);
});

test("el regreso al Muro restaura la posición solo tras cambiar de página", () => {
  const context = contextOf(socialLoginUrl("return"));
  window.location.pathname = "/onboarding";
  let frame: FrameRequestCallback | undefined;
  let restored = -1;
  Object.assign(globalThis, { requestAnimationFrame: (fn: FrameRequestCallback) => { frame = fn; } });
  Object.assign(document, { documentElement: { scrollHeight: 1800 } });
  Object.assign(window, { innerHeight: 800, scrollTo: ({ top }: ScrollToOptions) => { restored = top ?? 0; } });
  returnToPage({ replace: (url) => assert.equal(url, next) }, context.next, pendingLogin(context)?.scroll);
  frame?.(0);
  assert.equal(restored, -1);
  window.location.pathname = "/";
  frame?.(16);
  assert.equal(restored, 537);
});

test("cancelar o dejar vencer una acción impide retomarla", async (t) => {
  const first = contextOf(socialLoginUrl("follow", target, "Ana"));
  cancelLogin(first);
  finishPasswordLogin(first, user);
  assert.equal(await consumeLogin(first, user), null);
  const second = contextOf(socialLoginUrl("save", target));
  finishPasswordLogin(second, user);
  const later = Date.now() + 61 * 60 * 1000;
  t.mock.method(Date, "now", () => later);
  assert.equal(await consumeLogin(second, user), null);
});

test("sin almacenamiento, con destino inválido o al volver para confirmar no se ejecutan acciones", () => {
  assert.equal(pendingLogin(contextOf(socialLoginUrl("return", target)))?.intent, "return");
  assert.equal(pendingLogin(contextOf(socialLoginUrl("follow", "malformed")))?.intent, "return");
  localStorage.setItem = () => { throw new Error("Sin espacio"); };
  const fallback = contextOf(socialLoginUrl("save", target));
  assert.equal(fallback.next, next);
  assert.equal(fallback.flow, undefined);
});

test("los avisos mantienen el destino y distinguen la solicitud pendiente", () => {
  assert.equal(completedPath(next, "save", target), next.replace("#", `&done=save&target=${target}#`));
  assert.equal(completedPath("/a/ana", "follow", target), "/a/ana?done=follow");
  assert.equal(completedPath("/a/ana", "follow", target, true), "/a/ana?done=follow&pending=1");
  assert.equal(completedPath("/e/abc", "going", target), `/e/abc?done=going&target=${target}`);
});

test("dos pestañas no pisan la intención pendiente", () => {
  const first = contextOf(socialLoginUrl("save", target, "Uno"));
  const secondTarget = crypto.randomUUID();
  const second = contextOf(socialLoginUrl("going", secondTarget, "Dos"));
  const saved = pendingLogin(first);
  const going = pendingLogin(second);
  assert.equal(saved?.intent, "save");
  assert.equal(going?.intent, "going");
  assert.equal(saved && "target" in saved ? saved.target : null, target);
  assert.equal(going && "target" in going ? going.target : null, secondTarget);
});
