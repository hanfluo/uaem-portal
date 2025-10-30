    # UAEM Portal - Stripe-enabled (Example)


    Este proyecto incluye integración con Stripe Checkout y Webhooks.


    ## .env

Coloca tus variables en `server/.env` o en las variables de entorno del contenedor. Usa `.env.example` como plantilla.

Required variables (server):
- STRIPE_SECRET_KEY
- STRIPE_PUBLISHABLE_KEY
- STRIPE_WEBHOOK_SECRET
- FRONTEND_URL (e.g. http://localhost:5173)
- JWT_SECRET, JWT_REFRESH

## Stripe local testing with Stripe CLI
1. Instala Stripe CLI: https://stripe.com/docs/stripe-cli
2. Ejecuta el servidor (`node index.js` en server/) y luego en otra terminal:
   `stripe listen --forward-to localhost:4000/webhook`
   Copia el `Signing secret` que muestre y pégalo en STRIPE_WEBHOOK_SECRET.
3. Realiza un pago de prueba con tarjeta `4242 4242 4242 4242`.

## Nota
Los campos de Stripe en `.env.example` están vacíos por seguridad. 

