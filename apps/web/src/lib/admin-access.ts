export function adminAccessMessage(message: string): string {
  if (/migración del catálogo|migración de lugares/i.test(message)) return message;
  if (/admin_users|app_settings|catalog_/i.test(message) || /schema cache/i.test(message)) {
    return "Falta aplicar en la base la migración del catálogo y del admin.";
  }
  if (/venues\.(kind|slug|website_url)|column venues\./i.test(message)) {
    return "Falta aplicar en la base la migración de lugares.";
  }
  if (/acceso al admin|forbidden/i.test(message)) {
    return "Tu cuenta todavía no está en la lista de admins.";
  }
  if (/sesión|bearer|token|iniciar sesión/i.test(message)) {
    return "No pude confirmar tu sesión con la API. Recargá la página o volvé a entrar.";
  }
  return message || "No se pudo abrir el admin.";
}
