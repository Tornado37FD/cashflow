// Návratová stránka po přihlášení (MSAL 5 redirect bridge).
// Předá odpověď od Microsoftu zpět aplikaci a přesměruje na její úvodní stránku.
import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge'

broadcastResponseToMainFrame().catch(() => {
  window.location.replace(new URL('./', window.location.href).href)
})
