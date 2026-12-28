# Proposal. Taking a key from a registration page

Not built yet. A page that creates a key for someone new could offer to keep it in the extension, without copy and paste.

## Messages

1. The page looks for `window.nostr.offerKey`. If it isn't there, it offers the protected file as today.
2. The person presses a button on the page, which calls `offerKey({ name })`. No key is sent yet.
3. The extension opens its own window. It shows the site, and asks whether to take a key from it.
4. If the person accepts, the extension makes a one-time X25519 key pair and returns its public part with a random number.
5. The page encrypts the secret key for that public part, with the random number inside, and sends it.
6. The extension opens it, shows the public key and asks for the password of the vault. Then it answers with the public key, and the page erases its copy.

## Rules

- The origin comes from the browser, never from the message. Only https pages, and only the top one.
- It needs a click in the page and a yes in the window of the extension. One offer at a time, valid for two minutes and one use.
- The key goes through the page's own messages, where another script of the page could listen. That is why step 5 is encrypted, although a page that is already compromised also has the key it created. The window says that the site has seen this key.
- The new key doesn't replace the one in use without asking, and the site gets no permission from it.
- It starts as a key without a backup.
- Any site can use it. There is no list of allowed domains.
