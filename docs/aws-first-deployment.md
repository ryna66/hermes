# Deploy SIH26043 on AWS for the first time

This guide sets up a small demonstration with synthetic data. One Ubuntu server runs the website, Spring Boot, PostgreSQL and FastAPI. Caddy handles HTTPS and forwards requests starting with `/api` to Spring Boot. The database and attachments live on the server disk. You can close your laptop after setup.

**Before spending money**, check the [production phone delivery code](../core-platform/src/main/java/in/sih/platform/auth/UnavailableOtpDelivery.java). Phone sign-in returns 503. [Email sign-in](../core-platform/src/main/java/in/sih/platform/auth/EmailIdentityService.java) covers citizens, universities and industry. Admin and Government require a working phone gateway. A fresh database has no demo accounts. You can test citizen registration and submission with Amazon SES, but normal moderation and partner approvals need admin sign-in. Keep the development profile and its OTP logs private.

Use a domain or subdomain you control. Replace `sih.example.org` everywhere with its real name, without a trailing slash. Run each block in order. Stop if a command fails.

## 1. AWS console · create the server

1. Create an [AWS account](https://aws.amazon.com/) and protect the root account with [multi-factor authentication](https://docs.aws.amazon.com/IAM/latest/UserGuide/root-user-best-practices.html). Use a separate administrative identity for everyday work. Open Billing and Cost Management → [Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-create.html) and create a monthly budget with email alerts. An alert does not cap spending.
2. In [Lightsail](https://lightsail.aws.amazon.com/), choose **Create instance**. For users in India, choose Mumbai. Select Linux/Unix → OS only → Ubuntu 24.04 LTS. Choose a public IPv4 plan. The 4 GB, 2 vCPU, 80 GB Linux plan is listed at **US$24/month**. Check the [current price](https://aws.amazon.com/lightsail/pricing/) before creating it. Domain registration, backups, outgoing traffic over the allowance, email, SMS and taxes can add charges.
3. Create a new SSH key pair, download its private key to your Mac and name the file `sih.pem`. Keep it private. Name the instance `sih-demo` and create it.
4. Under Networking, [attach a static IPv4 address](https://docs.aws.amazon.com/lightsail/latest/userguide/lightsail-create-static-ip.html). At your domain provider, add an **A record** for the chosen host pointing to this address. For `sih.example.org`, the host is usually `sih`. Remove any stale AAAA record for that host.
5. In the [instance firewall](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-editing-firewall-rules.html), allow TCP 80 and 443 publicly. Restrict SSH port 22 to your own public IP. Check both IPv4 and IPv6 rules. Keep ports 5432, 8000 and 8080 private. If your IP changes, update the SSH rule.

## 2. AWS console · set up email

In Amazon Simple Email Service (SES), choose Mumbai. Under **Verified identities**, verify a sender email address or domain. In the [SES sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html), also verify each test recipient address. Request production access before allowing arbitrary recipients.

Open **SMTP settings** and [create SMTP credentials](https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html) for this region. Save the SMTP username, password and [regional endpoint](https://docs.aws.amazon.com/general/latest/gr/ses.html) privately. Use SMTP port 587 with STARTTLS. AWS console passwords and access keys cannot be used as SMTP passwords.

## 3. Mac terminal · build and transfer the app

Start at the repository root with the project's [prerequisites](../README.md#prerequisites) installed. Use the same terminal for this section. Replace the sample IP and domain.

```bash
export HOST=203.0.113.10
export SITE=sih.example.org
export KEY="$HOME/Downloads/sih.pem"
chmod 600 "$KEY"
dig +short "$SITE" A
```

The DNS result should include your static IPv4 address. The first SSH connection asks about the server identity. Compare the fingerprint with the server's host key using the Lightsail browser terminal before accepting it.

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
mvn -f core-platform/pom.xml -DskipTests package
(cd frontend && npm ci && VITE_API_URL="https://$SITE" VITE_EMAIL_AUTH_ENABLED=true npm run build)
```

Both builds must succeed. The frontend automatically adds `/api`. Only public values belong in Vite settings. Transfer just the built website, Java application and Python source.

```bash
BUNDLE=$(mktemp -d)
COPYFILE_DISABLE=1 tar -czf "$BUNDLE/sih.tgz" --exclude='__pycache__' \
  frontend/dist core-platform/target/core-platform-0.0.1-SNAPSHOT.jar \
  ai-service/app ai-service/constraints.txt ai-service/pyproject.toml
scp -i "$KEY" "$BUNDLE/sih.tgz" "ubuntu@$HOST:~/"
ssh -i "$KEY" "ubuntu@$HOST"
```

The terminal prompt should now show `ubuntu@`. The following commands run on AWS.

## 4. AWS server · install the services

Use this on a new instance. The database creation and user creation commands are one-time steps. If Ubuntu cannot locate Caddy, install the other packages without `caddy` and follow the [official Ubuntu installation instructions](https://caddyserver.com/docs/install#debian-ubuntu-raspbian) before continuing.

```bash
sudo apt update
sudo apt install -y openjdk-21-jre-headless postgresql python3-venv caddy
sudo systemctl enable --now postgresql
sudo adduser --system --group --home /var/lib/sih sih
sudo install -d -o sih -g sih -m 700 /var/lib/sih/uploads
sudo install -d /opt/sih /srv/sih
mkdir -p ~/release
tar -xzf ~/sih.tgz -C ~/release
sudo install -m 644 ~/release/core-platform/target/core-platform-0.0.1-SNAPSHOT.jar /opt/sih/core.jar
sudo cp -R ~/release/frontend/dist/. /srv/sih/
sudo chmod -R a+rX /srv/sih
sudo python3 -m venv /opt/sih/venv
sudo /opt/sih/venv/bin/pip install -c ~/release/ai-service/constraints.txt ~/release/ai-service
```

Create a dedicated PostgreSQL account. At the password prompts enter a new random password from a password manager. Use at least 32 random letters and digits for easy entry into the environment file.

```bash
sudo -u postgres createuser --pwprompt sih
sudo -u postgres createdb --owner=sih sih
psql -h 127.0.0.1 -U sih -d sih -c 'SELECT current_database(), current_user;'
```

Both values should be `sih`. Spring's Flyway migrations create the tables on first startup. This creates a blank database. To copy existing data, see the [paired backup and restore procedure](operations.md#release-recovery-and-rollback-on-the-target-host) before starting Spring. Files and database rows must stay together at the recorded absolute paths.

## 5. AWS server · enter private settings

Generate a signing secret once and save it in your password manager. Keep this file private. Never commit it or paste its contents into chat.

```bash
openssl rand -hex 32
sudo touch /etc/sih.env
sudo chmod 600 /etc/sih.env
sudo nano /etc/sih.env
```

Paste the following into the editor. Replace all placeholders and both occurrences of the domain. Save with **Ctrl+O**, **Enter**, then **Ctrl+X**.

```dotenv
SPRING_PROFILES_ACTIVE=prod
SERVER_ADDRESS=127.0.0.1
SERVER_PORT=8080
SERVER_FORWARD_HEADERS_STRATEGY=native
DB_URL=jdbc:postgresql://127.0.0.1:5432/sih
DB_USERNAME=sih
DB_PASSWORD=REPLACE_WITH_DATABASE_PASSWORD
JWT_SECRET=REPLACE_WITH_OPENSSL_OUTPUT
UPLOAD_DIR=/var/lib/sih/uploads
AI_BASE_URL=http://127.0.0.1:8000
CORS_ALLOWED_ORIGINS=https://sih.example.org
EMAIL_AUTH_ENABLED=true
EMAIL_PUBLIC_ORIGIN=https://sih.example.org
EMAIL_FROM=REPLACE_WITH_VERIFIED_SENDER
EMAIL_SMTP_HOST=email-smtp.ap-south-1.amazonaws.com
EMAIL_SMTP_PORT=587
EMAIL_SMTP_USERNAME=REPLACE_WITH_SES_SMTP_USERNAME
EMAIL_SMTP_PASSWORD=REPLACE_WITH_SES_SMTP_PASSWORD
EMAIL_SMTP_STARTTLS=true
```

## 6. AWS server · start the applications automatically

These two systemd services start on boot. Mock AI lets you test the workflow with synthetic responses. For actual model inference, see [AI setup](../ai-service/README.md) and size the machine separately.

```bash
sudo tee /etc/systemd/system/sih-ai.service >/dev/null <<'UNIT'
[Unit]
Description=SIH AI service
After=network.target

[Service]
User=sih
WorkingDirectory=/opt/sih
Environment=AI_MODE=mock
ExecStart=/opt/sih/venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

sudo tee /etc/systemd/system/sih-core.service >/dev/null <<'UNIT'
[Unit]
Description=SIH Java API
After=postgresql.service sih-ai.service
Wants=postgresql.service sih-ai.service

[Service]
User=sih
WorkingDirectory=/opt/sih
EnvironmentFile=/etc/sih.env
UMask=0077
ExecStart=/usr/bin/java -jar /opt/sih/core.jar
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

sudo systemctl daemon-reload
sudo systemctl enable --now sih-ai sih-core
```

Give Java a minute to start. Check both services.

```bash
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8080/actuator/health
```

Expect `ok` and `UP`. If either fails, inspect `sudo journalctl -u sih-core -u sih-ai -n 80 --no-pager`. After correcting settings, run `sudo systemctl restart sih-core`.

## 7. AWS server · connect the domain and HTTPS

Open `sudo nano /etc/caddy/Caddyfile` and replace the default sample on this fresh instance. Use your real domain. [Caddy](https://caddyserver.com/docs/caddyfile/patterns) handles the certificate and sends browser routes such as `/login` to React.

```caddyfile
sih.example.org {
    @api path /api /api/*
    handle @api {
        request_body {
            max_size 3MB
        }
        header Cache-Control "no-store"
        reverse_proxy 127.0.0.1:8080
    }
    @private path /actuator /actuator/* /swagger-ui/* /v3/api-docs*
    handle @private {
        respond 404
    }
    handle {
        root * /srv/sih
        try_files {path} /index.html
        file_server
    }
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

If HTTPS fails, check DNS, ports 80 and 443, then `sudo journalctl -u caddy -n 40 --no-pager`. A 502 usually means the Java service is unavailable. Type `exit` to return to your Mac.

## 8. Mac · test the deployment

```bash
curl -fsS "https://$SITE/api/challenges?page=0&size=1"
curl -I "https://$SITE/login"
curl -I "https://$SITE/actuator/health"
```

Expect JSON with an empty list on a fresh database, HTTP 200 for login and HTTP 404 for public management access. On your phone, open the site, refresh `/explore`, register with a verified test email, activate, sign in and submit a synthetic report with a small photo. Confirm it appears under **My challenges**. A submitted report stays private pending moderation.

For the full workflow, integrate an SMS delivery provider with `OtpDelivery`, verify delivery and use the [production onboarding commands](operations.md#bootstrap-production-accounts-and-organizations) to create the first admin and organizations. On this server the packaged JAR is `/opt/sih/core.jar`. Creating a database account alone cannot enable phone sign-in.

## 9. Protect the data and control costs

Enable [automatic snapshots](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-automatic-snapshots.html). Before accepting real data, test a coordinated PostgreSQL and upload restore, protect independent backups, and verify real authentication, mail, monitoring and access controls. One server is a single point of failure.

When finished, save any data you need, delete the demo instance, release the static IP and review snapshots, disks, DNS and other billable resources. [Lightsail billing](https://docs.aws.amazon.com/en_en/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html) continues for stopped instances.
