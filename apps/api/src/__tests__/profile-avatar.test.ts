import { describe, expect, it } from "vitest";
import { googleProfilePicture, ownMediaUrl } from "../services/profile-avatar.js";

describe("foto de perfil", () => {
  it("acepta solo la foto https de Google", () => {
    expect(googleProfilePicture({ picture: "https://lh3.googleusercontent.com/a/foto" })).toBe(
      "https://lh3.googleusercontent.com/a/foto",
    );
    expect(googleProfilePicture({ avatar_url: "https://example.com/foto.jpg" })).toBeNull();
    expect(googleProfilePicture({ picture: "http://lh3.googleusercontent.com/a/foto" })).toBeNull();
  });

  it("solo acepta una imagen guardada en la carpeta de esa cuenta", () => {
    const userId = "a0100000-0000-4000-8000-000000000001";
    expect(ownMediaUrl(userId, `https://example.supabase.co/storage/v1/object/public/media/${userId}/profile/a.jpg`)).toBe(true);
    expect(ownMediaUrl(userId, "https://example.supabase.co/storage/v1/object/public/media/otra/profile/a.jpg")).toBe(false);
    expect(ownMediaUrl(userId, "https://lh3.googleusercontent.com/a/foto")).toBe(false);
  });
});
