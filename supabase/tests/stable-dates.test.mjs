// Run without a live Supabase instance or persistent installation:
// npm exec --yes --package=@electric-sql/pglite -- sh -c 'NODE_PATH="${PATH%%/.bin:*}" node --test supabase/tests/stable-dates.test.mjs'
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const { PGlite } = createRequire(import.meta.url)("@electric-sql/pglite");
const author = "a0000000-0000-4000-8000-000000000001";
const reader = "a0000000-0000-4000-8000-000000000002";
const agenda = "b0000000-0000-4000-8000-000000000001";
const publisher = { id: author, name: "Ana", slug: "ana", isPrivate: false };
const timezone = "America/Argentina/Buenos_Aires";

async function setup(db) {
  // Supply Supabase primitives and omit only unrelated geo/vector extensions.
  await db.exec(`
    create role service_role bypassrls;
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    grant usage on schema auth to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select current_user::text $$;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean);
    create table storage.objects(bucket_id text, name text);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;
  `);
  for (const name of [
    "20260919120000_init", "20260919120100_storage", "20260919170223_grant_api_roles",
    "20260920231336_profile_event_contact", "20260922000000_profile_privacy",
    "20260922010000_stable_dates", "20260922020000_plan_actions",
    "20261219200000_save_own_plans",
  ]) {
    const sql = await readFile(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");
    await db.exec(sql.replace(/^create extension.*$/gm, "")
      .replace("geography(point, 4326)", "text").replace(/^create index .*venues_location_idx.*$/gm, ""));
  }
  await db.exec(`
    insert into auth.users values ('${author}'), ('${reader}');
    insert into public.profiles (id, slug, display_name) values ('${author}', 'ana', 'Ana'), ('${reader}', 'leo', 'Leo');
    insert into public.agendas (id, owner_id, slug, title) values ('${agenda}', '${author}', 'principal', 'Ana');
    set role service_role;
  `);
}

function series(hour, count) {
  return Array.from({ length: count }, (_, i) => {
    const day = `2099-03-${String(1 + i * 7).padStart(2, "0")}`;
    return {
      previous_starts_at: `${day}T19:00:00Z`,
      starts_at: `${day}T${hour}:00:00Z`,
      ends_at: `${day}T${hour + 1}:00:00Z`,
      all_day: false, timezone,
    };
  });
}

test("publicación, reprogramación, excepciones y reintento con referencias reales", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await setup(db);
  const save = async (event, rows, patch, identity = publisher) => {
    const { rows: [{ result }] } = await db.query(
      "select public.save_event_schedule($1,$2,$3,$4,$5,$6,$7) result",
      [event?.id, event?.updated_at, rows && JSON.stringify(rows), author, JSON.stringify(patch), ["taller"], JSON.stringify(identity)],
    );
    return result;
  };
  const regenerate = async (event, rows) => {
    const result = await db.query("select public.save_event_schedule($1,$2,$3) result",
      [event.id, event.updated_at, JSON.stringify(rows)]);
    return result.rows[0].result.inserted;
  };
  const initial = series(19, 4);
  const created = await save(null, initial, {
    ...initial[0], agenda_id: agenda, slug: "danza", title: "Taller de danza", visibility: "public",
    editorial_status: "published", rrule: "FREQ=WEEKLY;COUNT=4", location_mode: "online", is_free: false,
    language: "es", gallery_urls: [], linked_birthday: false, allow_contact: false,
  });
  const ids = created.occurrences.map(o => o.id);
  assert.equal(ids.length, 4);
  assert.equal((await db.query("select * from public.plan_saves where user_id=$1", [author])).rows.length, 4);
  await db.exec(`
    insert into public.plan_saves(user_id, occurrence_id) select '${reader}', id from public.event_occurrences;
    insert into public.plan_reposts(user_id, occurrence_id) select '${reader}', id from public.event_occurrences;
    update public.event_occurrences set is_exception=true, original_starts_at=starts_at,
      starts_at=starts_at+interval '1 day', ends_at=ends_at+interval '1 day' where id='${ids[1]}';
    update public.event_occurrences set cancelled=true where id='${ids[2]}';
  `);
  assert.equal(await regenerate(created.event, initial), 0);
  const targets = series(21, 3);
  const edited = await save(created.event, targets, { ...targets[0], rrule: "FREQ=WEEKLY;COUNT=3" });
  assert.deepEqual(edited.occurrences.map(o => o.id), ids);
  assert.equal(Date.parse(edited.occurrences[0].starts_at), Date.parse(targets[0].starts_at));
  assert.equal(Date.parse(edited.occurrences[1].starts_at), Date.parse("2099-03-09T19:00Z"));
  assert.deepEqual(edited.occurrences.map(o => o.cancelled), [false, false, true, true]);
  assert.equal(await regenerate(edited.event, targets), 0);
  await assert.rejects(regenerate(created.event, initial), /cambió/);
  assert.equal((await db.query("select * from public.plan_saves")).rows.length, 8);
  assert.equal((await db.query("select * from public.plan_saves where user_id=$1", [author])).rows.length, 4);
  assert.equal((await db.query("select * from public.plan_reposts")).rows.length, 4);

  const matches = async () => (await db.query("select * from public.repost_matches('Dánza', '2099-03-01')")).rows;
  await db.exec("set role anon");
  assert.equal((await matches())[0].id, ids[0]);
  await assert.rejects(regenerate(edited.event, targets), /permission denied/);
  await db.exec(`set role service_role; update public.profiles set is_private=true where id='${author}'`);
  await assert.rejects(save(edited.event, null, { title: "Otro" }), /audiencia/);
  await db.exec(`insert into public.follows(follower_id, following_id) values ('${reader}', '${author}');
    set role authenticated; set request.jwt.claim.sub = '${reader}'`);
  assert.equal((await matches()).length, 0);
  assert.equal((await db.query("select id from public.event_occurrences")).rows.length, 4);
  await db.exec(`set role service_role; delete from public.follows; set role authenticated`);
  assert.equal((await db.query("select id from public.event_occurrences")).rows.length, 0);
  await db.exec("set role service_role");
  const cancelled = await save(edited.event, null, { editorial_status: "cancelled" }, { ...publisher, isPrivate: true });
  assert.equal(cancelled.occurrences.every(o => o.cancelled), true);
  assert.equal(await regenerate(cancelled.event, targets), 0);
});
