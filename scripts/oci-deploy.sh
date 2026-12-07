#!/usr/bin/env bash
# LUXORA Platform — Oracle Cloud Free Tier Deployment
# Domain: luxora.echelonxventures.org
# Run in OCI Cloud Shell (bash)

set -euo pipefail

# ═══════════════════════════════════════════════════════════════
# CONFIGURATION — EDIT THESE BEFORE RUNNING
# ═══════════════════════════════════════════════════════════════

# Your domain (Caddy will auto-TLS via Let's Encrypt)
DOMAIN="luxora.echelonxventures.org"

# Email for Let's Encrypt / ACME
ACME_EMAIL="admin@${DOMAIN}"

# Compartment OCIDs
# Root compartment (tenancy) - for VCN, subnet, security list, public IP lookups
# Get from Console → Tenancy Details → Tenancy OCID (format: ocid1.tenancy.oc1..)
ROOT_COMPARTMENT_OCID="ocid1.tenancy.oc1..aaaaaaaax5lt4da2p6clfqqkyyvnfmye2ccovmc3bwjxdyyzyruanvdfjgea"  # <-- FILL: Tenancy OCID from Console → Tenancy Details

# Luxora child compartment - for compute instances, Object Storage, IAM user credentials
# Get from Console → Identity → Compartments → Luxora
COMPARTMENT_OCID="ocid1.compartment.oc1..aaaaaaaaotvb2vckwovvtk64fcapaxgg6m76bxmzcntv4zwvrpnqnx7pneqa"  # <-- FILL: Luxora compartment OCID

# SSH public key for VM access
SSH_PUB_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIXxjZfTO/9YVcz10Z9BzJQfDyJb4oLzQoHFxqvEy10A bipin@1234s-MacBook-Pro-8"  # <-- FILL: cat ~/.ssh/id_ed25519.pub

# OCI Region (from your console: India West / Mumbai = ap-mumbai-1)
REGION="ap-mumbai-1"

# VCN / Subnet names (using existing VCN-Astro resources)
VCN_NAME="VCN-Astro"
IGW_NAME="Internet gateway-VCN-Astro"
RT_NAME="default route table for VCN-Astro"
SECURITY_LIST_NAME="Default Security List for VCN-Astro"
PUBLIC_SUBNET_NAME="public subnet-VCN-Astro"
PUBLIC_IP_NAME="luxora-ip"

# VM Shapes (Always Free: VM.Standard.A1.Flex)
APP_SHAPE="VM.Standard.A1.Flex"
APP_OCPUS=4
APP_MEMORY_GBS=24

DB_SHAPE="VM.Standard.A1.Flex"
DB_OCPUS=2
DB_MEMORY_GBS=12

# Image: Ubuntu 24.04 Arm (Canonical)
IMAGE_OCID="ocid1.image.oc1.ap-mumbai-1.aaaaaaaa4sogqgbnshyvaejsymmzrq424rjlxzp2rdmmi3dftvd4tiqvoifq"  # <-- FILL: from Console → Images → Canonical Ubuntu 24.04 (Arm)

# ═══════════════════════════════════════════════════════════════
# DO NOT EDIT BELOW UNLESS YOU KNOW WHAT YOU'RE DOING
# ═══════════════════════════════════════════════════════════════

echo "🚀 LUXORA Deployment on Oracle Cloud Free Tier"
echo "   Domain: ${DOMAIN}"
echo "   Region: ${REGION}"
echo ""

# ─── Helpers ───
need() { command -v "$1" >/dev/null 2>&1 || { echo "❌ Missing: $1"; exit 1; }; }
need oci
need jq
need openssl

# ─── Validate Required Config ───
if [[ -z "${ROOT_COMPARTMENT_OCID}" ]]; then
  echo "❌ ROOT_COMPARTMENT_OCID not set — get Tenancy OCID from Console → Tenancy Details"
  exit 1
fi
if [[ -z "${COMPARTMENT_OCID}" ]]; then
  echo "❌ COMPARTMENT_OCID not set — get Luxora compartment OCID from Console → Identity → Compartments"
  exit 1
fi
if [[ -z "${SSH_PUB_KEY}" ]]; then
  echo "❌ SSH_PUB_KEY not set — run: cat ~/.ssh/id_ed25519.pub"
  exit 1
fi
if [[ -z "${IMAGE_OCID}" || "${IMAGE_OCID}" == *"..."* ]]; then
  echo "❌ IMAGE_OCID not set — get Ubuntu 24.04 Arm image OCID from Console → Images → Canonical"
  exit 1
fi

# ─── Generate Secrets ───
echo "🔐 Generating secrets..."
LUXORA_MASTER_KEY=$(openssl rand -hex 32)
LUXORA_PEPPER=$(openssl rand -base64 48)
LX_METRICS_TOKEN=$(openssl rand -hex 16)
PLATFORM_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=' | head -c 24)
ADMIN_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=' | head -c 24)
DB_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=' | head -c 24)

echo "   LUXORA_MASTER_KEY: ${LUXORA_MASTER_KEY}"
echo "   LX_METRICS_TOKEN:  ${LX_METRICS_TOKEN}"
echo "   PLATFORM_PASSWORD: ${PLATFORM_PASSWORD}"
echo "   ADMIN_PASSWORD:    ${ADMIN_PASSWORD}"
echo "   DB_PASSWORD:       ${DB_PASSWORD}"
echo ""

# ─── Lookup or Create Network Resources ───
echo "🌐 Looking up or creating network resources in VCN-Astro..."

# 1. VCN
VCN_OCID=$(oci network vcn list --compartment-id "${ROOT_COMPARTMENT_OCID}" --query "data[?\"display-name\"=='${VCN_NAME}'].id | [0]" --raw-output)
if [[ -z "${VCN_OCID}" || "${VCN_OCID}" == "null" ]]; then
  echo "   Creating VCN ${VCN_NAME}..."
  VCN_OCID=$(oci network vcn create --compartment-id "${ROOT_COMPARTMENT_OCID}" --cidr-block "10.0.0.0/16" --display-name "${VCN_NAME}" --dns-label "luxora" --query "data.id" --raw-output)
  echo "   Waiting for VCN to be available..."
  for i in {1..30}; do
    STATE=$(oci network vcn get --vcn-id "${VCN_OCID}" --query "data.\"lifecycle-state\"" --raw-output 2>/dev/null)
    [[ "${STATE}" == "AVAILABLE" ]] && break
    sleep 2
  done
fi
echo "   VCN: ${VCN_OCID}"

# 2. Internet Gateway
IGW_OCID=$(oci network internet-gateway list --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --query "data[?\"display-name\"=='${IGW_NAME}'].id | [0]" --raw-output)
if [[ -z "${IGW_OCID}" || "${IGW_OCID}" == "null" ]]; then
  echo "   Creating Internet Gateway ${IGW_NAME}..."
  IGW_OCID=$(oci network internet-gateway create --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --display-name "${IGW_NAME}" --is-enabled true --query "data.id" --raw-output)
fi
echo "   Internet Gateway: ${IGW_OCID}"

# 3. Route Table (default with 0.0.0.0/0 -> IGW)
RT_OCID=$(oci network route-table list --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --query "data[?\"display-name\"=='${RT_NAME}'].id | [0]" --raw-output)
if [[ -z "${RT_OCID}" || "${RT_OCID}" == "null" ]]; then
  echo "   Creating Route Table ${RT_NAME}..."
  RT_OCID=$(oci network route-table create --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --display-name "${RT_NAME}" --route-rules '[{"cidrBlock":"0.0.0.0/0","networkEntityId":"'${IGW_OCID}'"}]' --query "data.id" --raw-output)
else
  # Ensure route rule exists
  oci network route-table update --rt-id "${RT_OCID}" --route-rules '[{"cidrBlock":"0.0.0.0/0","networkEntityId":"'${IGW_OCID}'"}]' --force >/dev/null 2>&1
fi
echo "   Route Table: ${RT_OCID}"

# 4. Security List (with SSH/HTTP/HTTPS)
SECURITY_LIST_OCID=$(oci network security-list list --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --query "data[?\"display-name\"=='${SECURITY_LIST_NAME}'].id | [0]" --raw-output)
if [[ -z "${SECURITY_LIST_OCID}" || "${SECURITY_LIST_OCID}" == "null" ]]; then
  echo "   Creating Security List ${SECURITY_LIST_NAME}..."
  SECURITY_LIST_OCID=$(oci network security-list create --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --display-name "${SECURITY_LIST_NAME}" --egress-security-rules '[{"destination":"0.0.0.0/0","protocol":"all","isStateless":false}]' --ingress-security-rules '[{"source":"0.0.0.0/0","protocol":"6","tcpOptions":{"destinationPortRange":{"max":22,"min":22}},"isStateless":false},{"source":"0.0.0.0/0","protocol":"6","tcpOptions":{"destinationPortRange":{"max":80,"min":80}},"isStateless":false},{"source":"0.0.0.0/0","protocol":"6","tcpOptions":{"destinationPortRange":{"max":443,"min":443}},"isStateless":false}]' --query "data.id" --raw-output)
fi
echo "   Security List: ${SECURITY_LIST_OCID}"

# 5. Public Subnet
PUBLIC_SUBNET_OCID=$(oci network subnet list --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --query "data[?\"display-name\"=='${PUBLIC_SUBNET_NAME}'].id | [0]" --raw-output)
if [[ -z "${PUBLIC_SUBNET_OCID}" || "${PUBLIC_SUBNET_OCID}" == "null" ]]; then
  echo "   Creating Public Subnet ${PUBLIC_SUBNET_NAME}..."
  PUBLIC_SUBNET_OCID=$(oci network subnet create --compartment-id "${ROOT_COMPARTMENT_OCID}" --vcn-id "${VCN_OCID}" --cidr-block "10.0.0.0/24" --display-name "${PUBLIC_SUBNET_NAME}" --route-table-id "${RT_OCID}" --security-list-ids '["'${SECURITY_LIST_OCID}'"]' --query "data.id" --raw-output)
fi
echo "   Public Subnet: ${PUBLIC_SUBNET_OCID}"

# 6. Reserved Public IP (create if not exists)
PUBLIC_IP_OCID=$(oci network public-ip list --compartment-id "${ROOT_COMPARTMENT_OCID}" --scope REGION --query "data[?\"display-name\"=='${PUBLIC_IP_NAME}'].id | [0]" --raw-output)
if [[ -z "${PUBLIC_IP_OCID}" || "${PUBLIC_IP_OCID}" == "null" ]]; then
  echo "   Creating Reserved Public IP..."
  PUBLIC_IP_OCID=$(oci network public-ip create --compartment-id "${ROOT_COMPARTMENT_OCID}" --display-name "${PUBLIC_IP_NAME}" --lifetime RESERVED --scope REGION --query "data.id" --raw-output)
  # Wait for it to become available (poll)
  for i in {1..30}; do
    PUBLIC_IP_ADDR=$(oci network public-ip get --public-ip-id "${PUBLIC_IP_OCID}" --query "data.\"ip-address\"" --raw-output 2>/dev/null)
    if [[ -n "${PUBLIC_IP_ADDR}" && "${PUBLIC_IP_ADDR}" != "null" ]]; then
      break
    fi
    sleep 2
  done
else
  PUBLIC_IP_ADDR=$(oci network public-ip get --public-ip-id "${PUBLIC_IP_OCID}" --query "data.\"ip-address\"" --raw-output)
fi
if [[ -z "${PUBLIC_IP_ADDR}" || "${PUBLIC_IP_ADDR}" == "null" ]]; then
  echo "❌ Failed to get Public IP address"
  exit 1
fi
echo "   Public IP: ${PUBLIC_IP_ADDR} (${PUBLIC_IP_OCID})"

# ─── 1. Ensure Luxora compartment exists ───
echo "📦 Ensuring Luxora compartment exists..."
COMPARTMENT_OCID=$(oci iam compartment list --compartment-id "${ROOT_COMPARTMENT_OCID}" --all --query "data[?\"name\"=='Luxora'].id | [0]" --raw-output)
if [[ -z "${COMPARTMENT_OCID}" || "${COMPARTMENT_OCID}" == "null" ]]; then
  echo "   Creating Luxora compartment..."
  COMPARTMENT_OCID=$(oci iam compartment create --compartment-id "${ROOT_COMPARTMENT_OCID}" --name "Luxora" --description "LUXORA Platform resources" --query "data.id" --raw-output)
fi
echo "   Luxora Compartment: ${COMPARTMENT_OCID}"

# ─── 2. Create App VM ───
echo "🖥️  Creating App VM (luxora-app-1)..."

APP_CLOUD_INIT=$(cat <<'CLOUDINIT'
#cloud-config
package_update: true
packages:
  - docker.io
  - docker-compose-v2
  - git
  - curl
  - jq
  - nginx
runcmd:
  - systemctl enable --now docker
  - usermod -aG docker ubuntu
  - mkdir -p /opt/luxora
  - cd /opt/luxora && git clone https://github.com/echelonx-ventures/luxora-platform.git .
  - cp .env.example .env
write_files:
  - path: /opt/luxora/.env
    permissions: '0600'
    owner: ubuntu:ubuntu
    content: |
      NODE_ENV=production
      PORT=3000
      PLATFORM_PASSWORD=__PLATFORM_PASSWORD__
      ADMIN_PASSWORD=__ADMIN_PASSWORD__
      PLATFORM_EMAIL=platform@__DOMAIN__
      ADMIN_EMAIL=admin@__DOMAIN__
      LUXORA_MASTER_KEY=__LUXORA_MASTER_KEY__
      LUXORA_PEPPER=__LUXORA_PEPPER__
      LX_METRICS_TOKEN=__LX_METRICS_TOKEN__
      LX_LOG=json
      LX_TRUST_PROXY=1
      ACME_EMAIL=__ACME_EMAIL__
      LX_DB_DRIVER=postgres
      LX_PG_URL=postgres://luxora:__DB_PASSWORD__@__DB_PRIVATE_IP__:5432/luxora
      LX_CACHE=redis
      LX_QUEUE=redis
      REDIS_URL=redis://localhost:6379
      LX_BACKUP_S3_BUCKET=luxora-backups
      LX_BACKUP_S3_REGION=__REGION__
      LX_BACKUP_S3_ACCESS=__OCI_ACCESS_KEY__
      LX_BACKUP_S3_SECRET=__OCI_SECRET_KEY__
      LX_BACKUP_S3_ENDPOINT=https://__OCI_NAMESPACE__.compat.objectstorage.__REGION__.oraclecloud.com
CLOUDINIT
)

# Replace placeholders
APP_CLOUD_INIT="${APP_CLOUD_INIT/__PLATFORM_PASSWORD__/${PLATFORM_PASSWORD}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__ADMIN_PASSWORD__/${ADMIN_PASSWORD}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__DOMAIN__/${DOMAIN}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__LUXORA_MASTER_KEY__/${LUXORA_MASTER_KEY}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__LUXORA_PEPPER__/${LUXORA_PEPPER}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__LX_METRICS_TOKEN__/${LX_METRICS_TOKEN}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__ACME_EMAIL__/${ACME_EMAIL}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__DB_PASSWORD__/${DB_PASSWORD}}"
APP_CLOUD_INIT="${APP_CLOUD_INIT/__REGION__/${REGION}}"
# DB_PRIVATE_IP, OCI_ACCESS_KEY, OCI_SECRET_KEY, OCI_NAMESPACE filled later

# Encode cloud-init as base64 and write metadata to file (avoids CLI escaping issues)
APP_CLOUD_INIT_B64=$(echo "${APP_CLOUD_INIT}" | base64 -w0)

cat > /tmp/app-metadata.json <<METAEOF
{
  "ssh_authorized_keys": "${SSH_PUB_KEY}",
  "user_data": "${APP_CLOUD_INIT_B64}"
}
METAEOF

APP_INSTANCE_OCID=$(oci compute instance launch \
  --compartment-id "${COMPARTMENT_OCID}" \
  --availability-domain "$(oci iam availability-domain list --query "data[0].name" --raw-output)" \
  --shape "${APP_SHAPE}" \
  --shape-config '{"ocpus":'$APP_OCPUS',"memoryInGBs":'$APP_MEMORY_GBS'}' \
  --display-name "luxora-app-1" \
  --image-id "${IMAGE_OCID}" \
  --subnet-id "${PUBLIC_SUBNET_OCID}" \
  --assign-public-ip true \
  --metadata file:///tmp/app-metadata.json \
  --wait-for-state RUNNING \
  --query "data.id" --raw-output)

echo "   App VM: ${APP_INSTANCE_OCID}"

# Get App VM private IP
APP_PRIVATE_IP=$(oci compute instance list-vnics --instance-id "${APP_INSTANCE_OCID}" --query "data[0].\"private-ip\"" --raw-output)
echo "   App Private IP: ${APP_PRIVATE_IP}"

# ─── 3. Create DB VM ───
echo "🐘 Creating DB VM (luxora-db)..."

DB_CLOUD_INIT=$(cat <<'CLOUDINIT'
#cloud-config
package_update: true
packages:
  - postgresql-16
  - postgresql-client-16
runcmd:
  - systemctl enable --now postgresql
  - sudo -u postgres psql -c "CREATE USER luxora WITH ENCRYPTED PASSWORD '__DB_PASSWORD__';"
  - sudo -u postgres psql -c "CREATE DATABASE luxora OWNER luxora;"
  - sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE luxora TO luxora;"
  - sed -i "s/#listen_addresses = 'localhost'/listen_addresses = '*'/" /etc/postgresql/16/main/postgresql.conf
  - echo "host all all 10.0.0.0/16 scram-sha-256" >> /etc/postgresql/16/main/pg_hba.conf
  - systemctl restart postgresql
CLOUDINIT
)

DB_CLOUD_INIT="${DB_CLOUD_INIT/__DB_PASSWORD__/${DB_PASSWORD}}"
DB_CLOUD_INIT_B64=$(echo "${DB_CLOUD_INIT}" | base64 -w0)

# DB VM in same public subnet for simplicity (no NAT gateway on free tier)
# For production, use private subnet + NAT
cat > /tmp/db-metadata.json <<METAEOF
{
  "ssh_authorized_keys": "${SSH_PUB_KEY}",
  "user_data": "${DB_CLOUD_INIT_B64}"
}
METAEOF

DB_INSTANCE_OCID=$(oci compute instance launch \
  --compartment-id "${COMPARTMENT_OCID}" \
  --availability-domain "$(oci iam availability-domain list --query "data[0].name" --raw-output)" \
  --shape "${DB_SHAPE}" \
  --shape-config '{"ocpus":'$DB_OCPUS',"memoryInGBs":'$DB_MEMORY_GBS'}' \
  --display-name "luxora-db" \
  --image-id "${IMAGE_OCID}" \
  --subnet-id "${PUBLIC_SUBNET_OCID}" \
  --assign-public-ip false \
  --metadata file:///tmp/db-metadata.json \
  --wait-for-state RUNNING \
  --query "data.id" --raw-output)

echo "   DB VM: ${DB_INSTANCE_OCID}"

DB_PRIVATE_IP=$(oci compute instance list-vnics --instance-id "${DB_INSTANCE_OCID}" --query "data[0].\"private-ip\"" --raw-output)
echo "   DB Private IP: ${DB_PRIVATE_IP}"

# ─── 4. Create Object Storage Bucket ───
echo "🪣 Creating Object Storage bucket..."

NAMESPACE=$(oci os ns get --query "data" --raw-output)
echo "   Namespace: ${NAMESPACE}"

oci os bucket create --name luxora-backups --compartment-id "${COMPARTMENT_OCID}" >/dev/null 2>&1 || true
echo "   Bucket: luxora-backups"

# ─── 5. Generate Customer Secret Keys for Object Storage ───
echo "🔑 Generating Object Storage credentials..."

# Check if user already has keys
EXISTING_KEYS=$(oci os credential list --user-id "$(oci iam user list --compartment-id "${COMPARTMENT_OCID}" --query "data[0].id" --raw-output)" --query "data" --raw-output)
if echo "${EXISTING_KEYS}" | jq -e 'length > 0' >/dev/null; then
  OCI_ACCESS_KEY=$(echo "${EXISTING_KEYS}" | jq -r '.[0]."access-key"')
  OCI_SECRET_KEY=$(echo "${EXISTING_KEYS}" | jq -r '.[0]."secret-key"')
  echo "   Using existing keys"
else
  NEW_KEY=$(oci os credential create --user-id "$(oci iam user list --compartment-id "${COMPARTMENT_OCID}" --query "data[0].id" --raw-output)" --query "data" --raw-output)
  OCI_ACCESS_KEY=$(echo "${NEW_KEY}" | jq -r '."access-key"')
  OCI_SECRET_KEY=$(echo "${NEW_KEY}" | jq -r '."secret-key"')
  echo "   Created new keys"
fi

# ─── 6. Finalize .env on App VM ───
echo "📝 Finalizing .env on App VM..."

# Wait for cloud-init to finish (give it time)
sleep 30

# SSH and update .env with resolved values
ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null ubuntu@"${PUBLIC_IP_ADDR}" <<EOF
  cd /opt/luxora
  sed -i "s|__DB_PRIVATE_IP__|${DB_PRIVATE_IP}|g" .env
  sed -i "s|__OCI_ACCESS_KEY__|${OCI_ACCESS_KEY}|g" .env
  sed -i "s|__OCI_SECRET_KEY__|${OCI_SECRET_KEY}|g" .env
  sed -i "s|__OCI_NAMESPACE__|${NAMESPACE}|g" .env
  cat .env
EOF

# ─── 7. Deploy Application ───
echo "🚀 Deploying LUXORA..."

ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null ubuntu@"${PUBLIC_IP_ADDR}" <<'EOF'
  cd /opt/luxora
  docker compose up -d
  # Wait for healthy
  for i in {1..60}; do
    if curl -sf http://localhost:3000/healthz >/dev/null; then
      echo "✅ Health check passed"
      break
    fi
    sleep 2
  done
  docker compose exec -T luxora node scripts/preflight.js
EOF

# ─── 8. DNS Instructions ───
echo ""
echo "═══════════════════════════════════════════════════════════════"
echo "✅ DEPLOYMENT COMPLETE"
echo "═══════════════════════════════════════════════════════════════"
echo ""
echo "🌐 Public IP: ${PUBLIC_IP_ADDR}"
echo "🔗 Domain:    ${DOMAIN}"
echo ""
echo "📋 NEXT STEP — Configure DNS:"
echo "   In your DNS provider (Cloudflare, GoDaddy, etc.), add:"
echo ""
echo "   Type: CNAME"
echo "   Name: luxora"
echo "   Target: pub.luxora.oraclevcn.com"
echo "   Proxy: OFF (DNS only)  — Let Caddy handle TLS"
echo ""
echo "   Or if using apex domain (echelonxventures.org):"
echo "   Type: ALIAS / ANAME (or A record to ${PUBLIC_IP_ADDR})"
echo ""
echo "🔐 CREDENTIALS (SAVE THESE):"
echo "   Platform Admin: platform@${DOMAIN} / ${PLATFORM_PASSWORD}"
echo "   Store Admin:    admin@${DOMAIN}   / ${ADMIN_PASSWORD}"
echo "   Metrics Token:  ${LX_METRICS_TOKEN}"
echo "   Master Key:     ${LUXORA_MASTER_KEY}"
echo "   Pepper:         ${LUXORA_PEPPER}"
echo "   DB Password:    ${DB_PASSWORD}"
echo ""
echo "🎯 ACCESS:"
echo "   Console:     https://${DOMAIN}/console.html"
echo "   Health:      https://${DOMAIN}/healthz"
echo "   Readiness:   https://${DOMAIN}/readyz"
echo "   Metrics:     https://${DOMAIN}/metrics (Bearer: ${LX_METRICS_TOKEN})"
echo ""
echo "📁 SSH Access:"
echo "   ssh ubuntu@${PUBLIC_IP_ADDR}"
echo ""
echo "═══════════════════════════════════════════════════════════════"