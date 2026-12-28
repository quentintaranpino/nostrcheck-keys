# Proposal. The account at your address provider

Not built yet. The identity panel could show the space used, the limit and the balance of the account behind your address, at any provider that offers it.

## Discovery

The extension takes the domain from the address in the profile, and reads `https://<domain>/.well-known/nostr-account.json` only when the address points to the key in use and the panel is open.

```json
{ "version": 1, "summary": "https://example.com/api/v2/account/summary", "manage": "https://example.com/account" }
```

Both addresses have to be https and on that domain or one below it. Redirects are not followed. Without this document the panel shows nothing more, and no provider is written in the code.

## Summary

`GET` on `summary`, signed with NIP-98 for that exact address. Every field is optional.

```json
{ "addresses": ["ada@example.com"], "storage": { "used": 327155712, "limit": 1073741824 }, "balance": { "amount": 2100, "unit": "sat" } }
```

## Rules

- The person turns it on once per domain, because the request tells the provider that the extension is in use. It can be taken back from Sites.
- The extension builds the NIP-98 event itself. The provider never chooses what is signed.
- The answer is shown as text, with a size limit. It can't ask for actions or show links other than `manage`.
- The provider answers with CORS open and without cookies, since the signature is the only credential.
