# Test server: the moved store on the rented Linode

This runs the same moved Magento 2.4.9 store as the laptop preview, on the Linode, at `http://SERVER_IP/` (the Linode's IP address, shown on its page in the Linode dashboard). The whole site asks for a login first, so only the people testing it can see it. You run every command yourself; nobody else needs the server's password.

What to know while testing:

- **Plain http for now.** A real web address and HTTPS come later with a test domain.
- **Emails are off.** The store can't email anyone (it has no internet connection at all).
- **Payments:** only "Check / Money order" works; every other payment method and live shipping rate is off.
- **The admin address** is printed in `docker compose logs fpm` (the last lines, after "Preview 2/2").
- **Testing mode:** the store runs in Magento's developer mode (error details show on screen, pages are slower). That's fine for a handful of testers; the live server will run in production mode.

## Set it up (once)

1. **Resize the Linode to 4 GB.** Linode dashboard > your Linode > Resize > the 4 GB plan. The store doesn't fit in 1 GB, and the install script stops if there's less than about 4 GB.
2. **Open a terminal on the server.** From Windows PowerShell: `ssh root@SERVER_IP`. Or in the Linode dashboard: your Linode > **Launch LISH Console**, and log in as root.
3. **Install Docker** (also installs git; a few minutes):

       curl -fsSLO https://raw.githubusercontent.com/gideonkchan/fly-digital-print-site/main/magento/server/install_docker.sh
       bash install_docker.sh

   It works on CentOS 7, CentOS Stream 8/9, Rocky Linux and AlmaLinux 8/9. It also adds a 2 GB swap file, opens port 80 in the server's firewall, and makes the folder `/opt/fdp/incoming`. It is safe to run again.
4. **Get the site's files:**

       git clone https://github.com/gideonkchan/fly-digital-print-site.git /opt/fdp/site

5. **On the laptop, pack the moved store.** First get the latest kit (the packing script is new): download the `main` ZIP again and unzip it over `C:\fdp`, as before. Your moved store and `private\out` stay as they are. Then pack it as described in `magento/migration/README.md` ("Copy the moved store to the test server"). That makes `private\out\store.sql.gz` and `private\out\m249.tgz`.
6. **Copy the two files to the server.** In PowerShell on the laptop, in `magento\migration`:

       scp private\out\store.sql.gz private\out\m249.tgz root@SERVER_IP:/opt/fdp/incoming/

   They hold customer data and the store's secret key: copy them only to this server, never by email or any upload site.
7. **Load the store** (10 to 20 minutes):

       cd /opt/fdp/site/magento/server
       bash setup.sh

   The first time, it prints the **site login** (user `fdp` and a random password). Write it down or see it again later with `cat private/site-login.txt`. It also makes the database password; both stay in `private/`, which never goes to GitHub.
8. **Start the store:**

       docker compose up -d --build

   The first start takes several minutes. Watch it with `docker compose logs -f fpm` (Ctrl+C stops watching, not the store). When it prints "Preview 2/2", open `http://SERVER_IP/` and sign in with the site login. "502 Bad Gateway" until then is normal. Pages build slowly the first time.
9. **Admin account:** `docker compose exec -u www-data fpm php /work/m249/bin/magento admin:user:create` (asks for a name and password), then open the admin address from `docker compose logs fpm` (it's after the site login too).

If you use a Linode Cloud Firewall, allow incoming TCP port 80 there too.

## Open the site without the login

The site login keeps strangers out while the store holds real customer accounts. To let anyone with the address in, in `/opt/fdp/site/magento/server`:

    git pull
    echo NGINX_CONF=nginx-open.conf > .env
    docker compose up -d --force-recreate fpm web

The store restarts, which takes a few minutes ("502 Bad Gateway" until then). To put the login back: `rm .env`, then `docker compose up -d --force-recreate web`.

Before you open it, know that:
- **Real customers' accounts are in this copy.** Anyone who finds the address can sign in with their real password, over plain http (not encrypted) until HTTPS is added.
- **Orders can be placed** with "Check / Money order". Nobody is emailed about them, and they don't reach the live store.
- **Search engines are asked to stay away** (robots.txt and a noindex tag on every page), but the address still works for anyone who has it.
- **The admin sign-in** is at its printed address, also over plain http.

## Day to day

All of these run in `/opt/fdp/site/magento/server`:

- **Logs:** `docker compose logs --tail 50 fpm` (the store), `docker compose logs --tail 50 web` (visits), `docker compose logs db`.
- **Stop:** `docker compose down`. The store and its database are kept; `docker compose up -d` starts them again. It also starts by itself after a server reboot.
- **Update to the latest theme and code:** `git pull` then `docker compose up -d --build --force-recreate fpm web`. Each start copies our theme and add-ons in again.
- **Load a fresh copy from the laptop** (changes made while testing are lost): copy the two new files as in step 6, then `FORCE=1 bash setup.sh` and `docker compose up -d`.
- **Remove everything** (store, database and their data): `docker compose down -v`.
- **Keep `private/`.** It holds the database password. If it is lost while the database is still there, run `docker compose down -v` and set up again from step 7.
