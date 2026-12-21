import assert from "node:assert/strict";
import { test } from "node:test";
import {
  eventShareImageUrl,
  eventSharePreview,
  isAllowedShareImageUrl,
  mediaStoragePath,
  profileSharePreview,
} from "../share-preview";

const occurrence = {
  starts_at: "2026-12-21T23:00:00.000Z",
  ends_at: "2026-12-22T01:00:00.000Z",
  all_day: false,
  timezone: "America/Argentina/Buenos_Aires",
  cancelled: false,
  event: {
    title: "Milonga de verano",
    description_html: "<p>Pista abierta</p>",
    location_mode: "in_person",
    is_free: true,
    price_label: null,
    cover_image_url: "https://example.supabase.co/storage/v1/object/public/media/user/events/flyer.jpg",
    gallery_urls: [],
    author: { display_name: "Ana", avatar_url: "https://example.supabase.co/storage/v1/object/public/media/user/avatar.jpg" },
    venue: { name: "Club Social", zone: "San Telmo", city: "CABA" },
  },
};

test("el preview del evento muestra fecha, hora, lugar y autor", () => {
  const preview = eventSharePreview(occurrence);
  assert.equal(preview.title, "Milonga de verano");
  assert.match(preview.description, /21 de diciembre/);
  assert.match(preview.description, /20:00/);
  assert.match(preview.description, /Club Social/);
  assert.match(preview.description, /San Telmo/);
  assert.match(preview.description, /Gratis/);
  assert.match(preview.description, /de Ana/);
});

test("un evento cancelado o de día completo conserva la data principal", () => {
  const preview = eventSharePreview({ ...occurrence, cancelled: true, all_day: true });
  assert.match(preview.description, /^Cancelado · /);
  assert.match(preview.description, /Todo el día/);
});

test("el preview del perfil usa la bio pública y oculta datos de un perfil privado", () => {
  const open = profileSharePreview({
    display_name: "Ana",
    slug: "ana",
    bio: "Milongas y clases",
    public_location: "San Telmo",
    profile_type: "person",
    is_private: false,
  });
  assert.equal(open.title, "Ana");
  assert.match(open.description, /Milongas y clases/);
  assert.match(open.description, /San Telmo/);

  const closed = profileSharePreview({
    display_name: "Ana",
    slug: "ana",
    bio: "No debería verse",
    public_location: "San Telmo",
    profile_type: "person",
    is_private: true,
  });
  assert.equal(closed.description, "Perfil privado. Solicitá seguirlo para ver sus planes.");
});

test("la imagen del evento prioriza el flyer, luego la foto del lugar y cae al avatar", () => {
  assert.equal(
    eventShareImageUrl(occurrence),
    occurrence.event.cover_image_url,
  );
  const venueAvatar = "https://example.supabase.co/storage/v1/object/public/media/user/venues/club.jpg";
  assert.equal(
    eventShareImageUrl({
      ...occurrence,
      event: {
        ...occurrence.event,
        cover_image_url: null,
        gallery_urls: [],
        venue: { ...occurrence.event.venue, avatar_url: venueAvatar },
      },
    }),
    venueAvatar,
  );
  assert.equal(
    eventShareImageUrl({
      ...occurrence,
      event: { ...occurrence.event, cover_image_url: null, gallery_urls: [] },
    }),
    occurrence.event.author.avatar_url,
  );
});

test("solo acepta rutas de media propias y hosts de imagen conocidos", () => {
  assert.equal(
    mediaStoragePath("https://proj.supabase.co/storage/v1/object/public/media/abc/events/flyer.jpg"),
    "abc/events/flyer.jpg",
  );
  assert.equal(mediaStoragePath("/media/abc/avatar.png"), "abc/avatar.png");
  assert.equal(mediaStoragePath("/media/../secret"), null);
  assert.equal(isAllowedShareImageUrl("https://images.unsplash.com/photo.jpg"), true);
  assert.equal(isAllowedShareImageUrl("https://evil.example/photo.jpg"), false);
  assert.equal(isAllowedShareImageUrl("http://127.0.0.1:54321/storage/v1/object/public/media/a.jpg"), true);
});
