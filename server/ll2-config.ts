// Configuration partagée de l'accès Launch Library 2 (2.3.0).
//
// Source unique pour la base URL et les headers : avant la migration
// vers la 2.3.0, la version était copiée dans `app.ts` et
// `ll2-booster-service.ts`, ce qui rendait les montées de version
// fragiles. Tout nouvel appelant doit passer par ici.
//
// Token (optionnel) : le quota anonyme est de 15 appels/heure. Quand
// `LL2_TOKEN` est défini, on envoie `Authorization: Token <token>` (schéma
// `Token_Authentication` de LL2) ; sans token, le comportement anonyme
// historique est inchangé (200 tant que le quota tient, puis 429 avec
// fallback cache/bootstrap côté appelants).
export const LL2_BASE_URL = 'https://ll.thespacedevs.com/2.3.0'

export function ll2Headers(): Record<string, string> {
  const token = process.env.LL2_TOKEN?.trim()
  return {
    accept: 'application/json',
    ...(token ? { authorization: `Token ${token}` } : {}),
  }
}
