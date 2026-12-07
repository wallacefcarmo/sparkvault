#!/bin/sh
# Sobe o nginx (site, so local), o micro-backend MCP (127.0.0.1:8081) e o oauth2-proxy (login Entra ID) na porta 4180.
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

# Autenticacao Salesforce opcional para as acoes ao vivo (/api/*).
# Se SFDX_AUTH_URL estiver definida e o sf CLI existir na imagem, autentica a org em tempo de boot
# usando arquivo temporario 600 apagado logo em seguida.
if [ -n "${SFDX_AUTH_URL:-}" ] && command -v sf >/dev/null 2>&1; then
  export SF_ORG="${SF_ORG:-sparkvault-org}"
  (umask 077 && printf '%s' "$SFDX_AUTH_URL" > /tmp/.sf-auth-url)
  if sf org login sfdx-url --sfdx-url-file /tmp/.sf-auth-url --alias "$SF_ORG" >/dev/null 2>&1; then
    echo "Salesforce CLI autenticado para acoes ao vivo (org: $SF_ORG)."
  else
    echo "AVISO: falha ao autenticar SFDX_AUTH_URL; acoes ao vivo podem falhar."
  fi
  rm -f /tmp/.sf-auth-url
fi

# Micro-backend MCP somente em 127.0.0.1:8081 (atras do nginx + oauth2-proxy).
if [ -f /opt/sparkvault-api/server.mjs ] && command -v node >/dev/null 2>&1; then
  node /opt/sparkvault-api/server.mjs &
fi

nginx

# Quem pode entrar. ALLOWED_EMAILS (lista) tem prioridade: so esses e-mails, o dominio e ignorado.
# Sem lista, vale ALLOWED_EMAIL_DOMAINS (vazio = qualquer conta que o Entra deixar logar; ative Assignment required no Entra).
if [ -n "${ALLOWED_EMAILS:-}" ]; then
  echo "$ALLOWED_EMAILS" | tr ',; \t\r' '\n\n\n\n\n' | tr 'A-Z' 'a-z' | sed '/^$/d' > /etc/oauth2-proxy/emails.txt
  echo "Acesso restrito a $(wc -l < /etc/oauth2-proxy/emails.txt) e-mail(s) de ALLOWED_EMAILS."
  set -- --authenticated-emails-file=/etc/oauth2-proxy/emails.txt
else
  set -- --email-domain="${ALLOWED_EMAIL_DOMAINS:-*}"
fi

# Segredos passados por variavel de ambiente (nao aparecem em /proc/1/cmdline nem ps).
export OAUTH2_PROXY_CLIENT_SECRET="${ENTRA_CLIENT_SECRET}"
export OAUTH2_PROXY_COOKIE_SECRET="${COOKIE_SECRET}"

exec oauth2-proxy "$@" \
  --provider=oidc \
  --provider-display-name=Microsoft \
  --oidc-issuer-url="https://login.microsoftonline.com/${ENTRA_TENANT_ID}/v2.0" \
  --client-id="${ENTRA_CLIENT_ID}" \
  --scope="openid email profile" \
  --oidc-email-claim=preferred_username \
  --redirect-url="https://${SITE_HOST}/oauth2/callback" \
  --upstream=http://127.0.0.1:8080 \
  --http-address=0.0.0.0:4180 \
  --reverse-proxy=true \
  --pass-user-headers=true \
  --custom-templates-dir=/etc/oauth2-proxy/templates \
  --prompt=select_account \
  --cookie-name=__Host-sparkvault \
  --cookie-httponly=true \
  --cookie-secure=true \
  --cookie-samesite=lax \
  --cookie-expire=168h \
  --silence-ping-logging=true
