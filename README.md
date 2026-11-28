# Trading

A personal, local-only trading app for one LYNX (Interactive Brokers) Account. Stage 1 is a read-only Portfolio view. Domain terms are in [GLOSSARY.md](GLOSSARY.md); decisions are in [docs/adr](docs/adr).

## Run it

1. Start the IBKR Client Portal Gateway, which is not committed. See ADR 0001 for how it is set up.

   ```bash
   cd gateway && bin/run.sh root/conf.yaml
   ```

2. Log in at https://localhost:5055 with your LYNX account and approve 2FA in the phone app. The session lasts at most a day.
3. Start the app, then open http://localhost:3000.

   ```bash
   npm run dev
   ```

Optional: for realized P&L and dividends this year, set up an IBKR Flex Query and token as described in [docs/flex-setup.md](docs/flex-setup.md).

The app listens only on 127.0.0.1. Only its server talks to the gateway; the browser never does. To use a different gateway address, set `IBKR_GATEWAY_URL`. It must point at this machine.

## Test

```bash
npm test
```
