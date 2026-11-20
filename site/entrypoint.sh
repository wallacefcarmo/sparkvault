#!/bin/sh
# Sobe o nginx (site, so local) e o oauth2-proxy (login Entra ID) na porta publica 4180.
# Sem as variaveis do Entra, nao serve o site: a 4180 responde 503 (falha fechada).
set -e

faltando=""
for v in SITE_HOST ENTRA_TENANT_ID ENTRA_CLIENT_ID ENTRA_CLIENT_SECRET COOKIE_SECRET; do
  eval "val=\${$v:-}"
  [ -z "$val" ] && faltando="$faltando $v"
done

if [ -n "$faltando" ]; then
  echo "Login Entra ID nao configurado (faltam:$faltando). Site bloqueado: 4180 responde 503."
  rm -f /etc/nginx/conf.d/default.conf
  cp /etc/nginx/sem-login.conf /etc/nginx/conf.d/sem-login.conf
  exec nginx -g 'daemon off;'
fi

nginx

# Quem pode entrar. ALLOWED_EMAILS (lista) tem prioridade: so esses e-mails, o dominio e ignorado.
# Sem lista, vale ALLOWED_EMAIL_DOMAINS (padrao: qualquer conta que o Entra deixar logar).
if [ -n "${ALLOWED_EMAILS:-}" ]; then
  echo "$ALLOWED_EMAILS" | tr ',; ' '\n\n\n' | tr 'A-Z' 'a-z' | sed '/^$/d' > /etc/oauth2-proxy/emails.txt
  echo "Acesso restrito a $(wc -l < /etc/oauth2-proxy/emails.txt) e-mail(s) de ALLOWED_EMAILS."
  set -- --authenticated-emails-file=/etc/oauth2-proxy/emails.txt
else
  set -- --email-domain="${ALLOWED_EMAIL_DOMAINS:-*}"
fi

exec oauth2-proxy "$@" \
  --provider=oidc \
  --provider-display-name=Microsoft \
  --oidc-issuer-url="https://login.microsoftonline.com/${ENTRA_TENANT_ID}/v2.0" \
  --client-id="${ENTRA_CLIENT_ID}" \
  --client-secret="${ENTRA_CLIENT_SECRET}" \
  --scope="openid email profile" \
  --oidc-email-claim=preferred_username \
  --redirect-url="https://${SITE_HOST}/oauth2/callback" \
  --upstream=http://127.0.0.1:8080 \
  --http-address=0.0.0.0:4180 \
  --reverse-proxy=true \
  --custom-templates-dir=/etc/oauth2-proxy/templates \
  --prompt=select_account \
  --cookie-secret="${COOKIE_SECRET}" \
  --cookie-secure=true \
  --cookie-samesite=lax \
  --cookie-expire=168h \
  --silence-ping-logging=true
