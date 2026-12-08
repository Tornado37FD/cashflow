// Registrace aplikace v Microsoft Entra (jen osobní účty, typ SPA).
// Client ID je veřejný údaj, žádné tajemství (SPEC.md, sekce 2).
export const AUTH = {
  clientId: 'd56f5a49-2fd9-46c8-bd13-4956e94aed62',
  authority: 'https://login.microsoftonline.com/consumers',
  // offline_access, openid a profile přidává MSAL sám.
  scopes: ['User.Read', 'Files.ReadWrite.AppFolder'],
}
