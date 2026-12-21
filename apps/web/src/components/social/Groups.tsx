"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CalendarPlus, ChevronRight, Users, X } from "lucide-react";
import { FollowButton } from "@/components/agenda/FollowButton";
import { createClient } from "@/lib/supabase/client";
import type { PlanGroup as Group } from "@/lib/social";
import { groupSelection, type GroupSelection } from "./group-selection";
import { track, type AnalyticsOrigin } from "@/lib/analytics";

type PickerProps = GroupSelection & { occurrenceId: string; recurring?: boolean; origen?: AnalyticsOrigin };
type GroupScope = "occurrence" | "series";

const errors: Record<string, string> = {
  group_profile_required: "Completá tu perfil para participar.",
  group_access_denied: "Ya no tenés permiso para hacer ese cambio.",
  group_plan_unavailable: "Solo podés sumar planes públicos vigentes de perfiles públicos.",
  group_invitation_invalid: "El enlace venció o se revocó. Pedile otro a quien te invitó.",
};

function useGroupAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function run(action: () => Promise<string>) {
    setMessage("");
    setError("");
    startTransition(async () => {
      try {
        setMessage(await action());
      } catch (e) {
        const code = e && typeof e === "object" && "message" in e ? String(e.message) : "";
        setError(errors[code] ?? "No se pudo completar la acción. Volvé a intentar.");
      }
      router.refresh();
    });
  }

  const feedback = error ? (
    <p role="alert" className="text-sm text-red-400">{error}</p>
  ) : (
    <p role="status" className="text-sm text-accent">{pending ? "Actualizando…" : message}</p>
  );
  return { pending, run, feedback };
}

function GroupDialog({ title, children, close }: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={close}
      aria-labelledby={titleId}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-border bg-canvas p-5 text-left text-sm font-normal text-ink backdrop:bg-black/70"
      onClick={(event) => event.stopPropagation()}
    >
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
        <button type="button" className="btn-ghost-cal" aria-label="Cerrar" onClick={() => ref.current?.close()}>
          <X className="size-5" aria-hidden />
        </button>
      </header>
      {children}
    </dialog>
  );
}

function CreateGroup({ onCreated, action }: {
  onCreated: (id: string) => void;
  action: ReturnType<typeof useGroupAction>;
}) {
  const [name, setName] = useState("");
  return (
    <form
      className="space-y-2 border-t border-border pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        action.run(async () => {
          const { data, error } = await createClient().rpc("create_plan_group", { p_name: name.trim() });
          if (error) throw error;
          track("grupo", "crear", "grupo");
          setName("");
          onCreated(data);
          return `Creaste ${name.trim()}.`;
        });
      }}
    >
      <label className="block">
        Crear grupo privado
        <input
          className="input-field mt-2"
          placeholder="Por ejemplo, Danza"
          maxLength={80}
          required
          disabled={action.pending}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button className="btn-secondary" disabled={action.pending || !name.trim()}>Crear grupo</button>
    </form>
  );
}

export function GroupPicker(props: PickerProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Sumar a grupo"
        title="Sumar a grupo"
        aria-haspopup="dialog"
        className={`plan-button ${props.contributions.length ? "text-accent" : ""}`}
        onClick={(event) => {
          event.stopPropagation();
          track(props.origen ?? "ficha", "abrir", "grupo", { ocurrencia: props.occurrenceId });
          setOpen(true);
        }}
      >
        <CalendarPlus className="size-[18px]" aria-hidden />
      </button>
      {open && (
        <GroupDialog title="Sumar a grupo" close={() => setOpen(false)}>
          <Destinations {...props} origen={props.origen ?? "ficha"} />
        </GroupDialog>
      )}
    </>
  );
}

function Destinations({ groups, contributions, occurrenceId, userId, recurring = false, origen = "ficha" }: PickerProps) {
  const action = useGroupAction();
  const [edits, setEdits] = useState<Record<string, boolean>>({});
  const [names, setNames] = useState<Record<string, string> | null>(null);
  const [askingScope, setAskingScope] = useState(false);
  const { destinations, add, remove } = groupSelection({ groups, contributions, userId }, edits);

  // Cargar identidades solo al abrir el selector, no por cada fila del Muro.
  useEffect(() => {
    let active = true;
    const ids = new Set([userId, ...contributions.filter((c) => !c.name).map((c) => c.added_by)]);
    void createClient().from("profiles_public").select("id, display_name").in("id", [...ids])
      .then(({ data }) => {
        if (active) setNames(Object.fromEntries((data ?? []).map((p) => [p.id, p.display_name])));
      });
    return () => { active = false; };
  }, [userId, contributions]);

  function save(scope: GroupScope = "occurrence") {
    if (recurring && !askingScope) {
      setAskingScope(true);
      return;
    }
    action.run(async () => {
      const { error } = await createClient().rpc("edit_group_plans", {
        p_occurrence_id: occurrenceId, p_add: add, p_remove: remove, p_scope: scope,
      });
      if (error) throw error;
      track(origen, "sumar", "grupo", { ocurrencia: occurrenceId, valor: scope, altas: add.length, bajas: remove.length });
      setEdits({});
      setAskingScope(false);
      return scope === "series"
        ? "Cambios guardados en todas las fechas de la serie. Tu agenda personal no cambió."
        : "Cambios guardados. Tu agenda personal no cambió.";
    });
  }

  return (
    <div className="space-y-4">
      <p className="text-ink-muted">
        {names?.[userId] ? `Participás como ${names[userId]}. ` : ""}
        Solo el grupo ve tus aportes. No se guardan en Mi agenda ni se publican en tu perfil.
      </p>
      {groups.length > 0 ? (
        <>
          <fieldset disabled={action.pending} className="divide-y divide-border">
            <legend className="sr-only">Grupos que incluyen este plan</legend>
            {destinations.map(({ group, contribution, checked, locked }) => {
              const by = contribution?.added_by;
              return (
                <label key={group.id} className="flex items-center gap-3 py-3">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-accent"
                    checked={checked}
                    disabled={locked}
                    onChange={(event) => {
                      setAskingScope(false);
                      setEdits({ ...edits, [group.id]: event.target.checked });
                    }}
                  />
                  <span className="min-w-0 break-words">
                    {group.name}
                    {by && (
                      <span className="block text-xs text-ink-muted">
                        {by === userId ? "Lo sumaste vos" : `Lo sumó ${contribution.name ?? names?.[by] ?? "otra persona"}`}
                        {locked && " · Solo esa persona o quien administra puede retirarlo"}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </fieldset>
          {names && !names[userId] && <p role="alert">No pudimos verificar tu nombre. Volvé a abrir el selector.</p>}
          {askingScope ? (
            <div className="space-y-3 rounded-xl bg-surface p-3">
              <p className="font-medium">Este plan se repite. ¿Qué fechas querés cambiar?</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" disabled={action.pending}
                  onClick={() => save("occurrence")}>
                  Solo esta fecha
                </button>
                <button type="button" className="btn-primary" disabled={action.pending}
                  onClick={() => save("series")}>
                  Todas las fechas
                </button>
                <button type="button" className="pill" disabled={action.pending}
                  onClick={() => setAskingScope(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn-primary" onClick={() => save()}
              disabled={action.pending || !names?.[userId] || !(add.length || remove.length)}>
              Aplicar cambios
            </button>
          )}
        </>
      ) : <p>Todavía no tenés grupos. Creá uno para sumar este plan.</p>}
      {action.feedback}
      <CreateGroup action={action} onCreated={(id) => {
        setAskingScope(false);
        setEdits({ ...edits, [id]: true });
      }} />
    </div>
  );
}

export function GroupManager({ groups }: { groups: Group[] }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const group = groups.find((g) => g.id === selected);
  const action = useGroupAction();
  return (
    <>
      <button type="button" className="btn-secondary px-2 sm:px-4" aria-label="Grupos"
        aria-haspopup="dialog" onClick={() => { track("calendario", "abrir", "grupos"); setSelected(""); setOpen(true); }}>
        <Users className="size-4" aria-hidden /> <span className="hidden sm:inline">Grupos</span>
      </button>
      {open && (
        <GroupDialog title="Grupos privados" close={() => { setOpen(false); setSelected(""); }}>
          {group ? (
            <GroupDetails group={group} back={() => setSelected("")} close={() => setOpen(false)} />
          ) : (
            <div className="space-y-4">
              <p className="text-ink-muted">Armá agendas con otras personas. Solo se entra por invitación.</p>
              {groups.map((g) => (
                <button type="button" key={g.id} disabled={action.pending}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-surface px-3 py-3 text-left"
                  onClick={() => setSelected(g.id)}>
                  <span className="break-all">{g.name}</span>
                  <ChevronRight className="size-4 shrink-0" aria-hidden />
                </button>
              ))}
              <CreateGroup action={action} onCreated={setSelected} />
              {action.feedback}
            </div>
          )}
        </GroupDialog>
      )}
    </>
  );
}

type Member = {
  user_id: string;
  is_me: boolean;
  display_name: string | null;
  slug: string | null;
  is_private: boolean;
  following: boolean;
  pending: boolean;
};

function GroupDetails({ group, back, close }: { group: Group; back: () => void; close: () => void }) {
  const action = useGroupAction();
  const [members, setMembers] = useState<Member[]>([]);
  const me = members.find((m) => m.is_me)?.user_id;
  const [failed, setFailed] = useState(false);
  const [expires, setExpires] = useState("");
  const [link, setLink] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const admin = me === group.owner_id;

  useEffect(() => {
    let active = true;
    const client = createClient();
    void Promise.all([
      client.from("group_roster").select("user_id, is_me, display_name, slug")
        .eq("group_id", group.id).order("joined_at"),
      client.from("group_invitations").select("expires_at").eq("group_id", group.id).maybeSingle(),
    ]).then(async ([list, invite]) => {
      if (!active) return;
      if (!list.data?.some((m) => m.is_me) || invite.error) return setFailed(true);
      const ids = list.data.map((member) => member.user_id);
      const me = list.data.find((member) => member.is_me)?.user_id;
      const [profiles, follows, requests] = await Promise.all([
        client.from("profiles_public").select("id, is_private").in("id", ids),
        me ? client.from("follows").select("following_id").eq("follower_id", me).in("following_id", ids) : { data: [] },
        me ? client.from("follow_requests").select("following_id").eq("follower_id", me).in("following_id", ids) : { data: [] },
      ]);
      if (!active) return;
      const privateById = new Map((profiles.data ?? []).map((profile) => [profile.id, Boolean(profile.is_private)]));
      const following = new Set((follows.data ?? []).map((row) => row.following_id));
      const pending = new Set((requests.data ?? []).map((row) => row.following_id));
      setMembers(list.data.map((member) => ({
        ...member,
        is_private: privateById.get(member.user_id) ?? false,
        following: following.has(member.user_id),
        pending: pending.has(member.user_id),
      })));
      setExpires(invite.data?.expires_at ?? "");
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [group.id]);

  function invitation(issue: boolean) {
    if (issue && expires && !window.confirm("¿Reemplazar el enlace? El anterior dejará de funcionar.")) return;
    action.run(async () => {
      const { data, error } = await createClient().rpc("manage_group_invitation", {
        p_group_id: group.id, p_issue: issue,
      }).maybeSingle<{ token: string; expires_at: string }>();
      if (error) throw error;
      track("grupo", issue ? "crear" : "revocar", "invitacion");
      setLink(data ? `${window.location.origin}/invitacion/${data.token}` : "");
      setCopyStatus("");
      setExpires(data?.expires_at ?? "");
      return issue ? "Copiá el enlace antes de cerrar esta ventana." : "Enlace revocado.";
    });
  }

  function remove(member: Member) {
    const leaving = me === member.user_id;
    const question = leaving
      ? `¿Salir de ${group.name}? Tus aportes van a quedar en el grupo.`
      : `¿Quitar a ${member.display_name ?? "esta persona"}? También se revocará el enlace de invitación.`;
    if (!window.confirm(question)) return;
    action.run(async () => {
      const { error } = await createClient().rpc("remove_group_member", {
        p_group_id: group.id, p_user_id: member.user_id,
      });
      if (error) throw error;
      track("grupo", leaving ? "salir" : "quitar", "miembro");
      if (leaving) back();
      setMembers(members.filter((m) => m.user_id !== member.user_id));
      setLink("");
      setExpires("");
      return "Se quitó a la persona del grupo.";
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      track("grupo", "copiar", "invitacion");
      setCopyStatus("Enlace copiado.");
    } catch {
      setCopyStatus("Seleccioná y copiá el enlace de arriba.");
    }
  }

  return (
    <div className="space-y-4">
      <button type="button" className="text-accent" disabled={action.pending} onClick={back}>← Todos los grupos</button>
      <h3 className="break-all text-base font-semibold">{group.name}</h3>
      <div className="flex flex-wrap gap-2">
        <Link href={`/grupos/${group.id}`} className="btn-primary" onClick={close}>Ver integrantes</Link>
        <Link href={`/mi-agenda?grupo=${group.id}`} className="btn-secondary" onClick={close}>Ver en Calendario</Link>
      </div>
      {failed ? <p role="alert">No se pudo cargar el grupo. Verificá si aún tenés acceso.</p>
        : !me && <p role="status">Cargando grupo…</p>}
      {admin && (
        <section className="space-y-3">
          <h4 className="font-medium">Invitar por enlace</h4>
          <p className="text-ink-muted">
            Cualquiera con el enlace puede unirse.
            {expires ? ` Vence el ${new Date(expires).toLocaleDateString("es-AR")}.` : " Dura 7 días."}
          </p>
          {link && (
            <>
              <input className="input-field" aria-label="Enlace de invitación" readOnly value={link}
                onFocus={(event) => event.target.select()} />
              <button type="button" className="btn-primary" onClick={copy}>Copiar enlace</button>
              <p role="status">{copyStatus}</p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-accent" disabled={action.pending} onClick={() => invitation(true)}>
              {expires ? "Reemplazar enlace" : "Crear enlace"}
            </button>
            {expires && (
              <button type="button" className="btn-secondary" disabled={action.pending} onClick={() => invitation(false)}>
                Revocar
              </button>
            )}
          </div>
        </section>
      )}
      {action.feedback}
      {me && (
        <section>
          <h4 className="font-medium">Integrantes ({members.length})</h4>
          <ul className="divide-y divide-border">
            {members.map((member) => (
              <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="min-w-0 break-words">
                  {member.slug ? (
                    <Link href={`/a/${member.slug}`} className="hover:text-accent" onClick={close}>
                      {member.display_name ?? "Perfil no disponible"}
                      {member.user_id === me && " (vos)"}
                    </Link>
                  ) : (
                    <>
                      {member.display_name ?? "Perfil no disponible"}
                      {member.user_id === me && " (vos)"}
                    </>
                  )}
                  <span className="block text-xs text-ink-muted">
                    {member.slug && `@${member.slug}`}
                    {member.user_id === group.owner_id && " · Administra"}
                    {member.is_private && " · Perfil privado"}
                  </span>
                </span>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {member.user_id !== me && member.slug ? (
                    <FollowButton
                      profileId={member.user_id}
                      agendaSlug={member.slug}
                      displayName={member.display_name ?? member.slug}
                      isPrivate={member.is_private}
                      initialFollowing={member.following}
                      initialPending={member.pending}
                      loggedIn
                      origen="grupo"
                    />
                  ) : null}
                  {member.user_id !== group.owner_id && (admin || member.user_id === me) && (
                    <button type="button" className="btn-secondary shrink-0" disabled={action.pending}
                      onClick={() => remove(member)}>
                      {admin ? "Quitar" : "Salir del grupo"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function AcceptGroupInvitation({ token }: { token: string }) {
  const router = useRouter();
  const action = useGroupAction();
  return (
    <div className="space-y-2">
      <button type="button" className="btn-primary" disabled={action.pending}
        onClick={() => action.run(async () => {
          const { data, error } = await createClient().rpc("accept_group_invitation", { p_token: token });
          if (error) throw error;
          track("invitacion", "aceptar", "grupo");
          router.replace(`/grupos/${data}`);
          return "Ya sos parte del grupo.";
        })}>
        Aceptar invitación
      </button>
      {action.feedback}
    </div>
  );
}
