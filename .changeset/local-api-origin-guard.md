---
"@juejin-opensource/jusage-core": patch
"@juejin-opensource/jusage": patch
---

Websites opened in your browser can no longer read or change the local usage panel API. The panel only accepts requests from itself, the local dashboard dev servers, and loopback, IP or `--host` addresses. Changing the cloud API URL now signs you out, so your token is never sent to a different server.
