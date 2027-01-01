# PoeLens

A self-hosted companion app for Path of Exile 2 (and later Path of Exile 1). It records economy prices over time, lets you watch the items you care about, and answers price questions over MCP.

**Status:** live at https://poelens.com with hourly price history from [poe.ninja](https://poe.ninja), a configurable economy view, search across everything, per-item history charts, a watchlist, dashboards, themes, an MCP server and invite-only accounts. The [desktop app](#desktop-app) is built for macOS and Windows. An Android app is still to come; see [ROADMAP.md](ROADMAP.md).

## Desktop app

A window onto https://poelens.com: you sign in with the same account, and changes to the site reach the app without a new install. Download it from the [Releases page](https://github.com/ottojaa/PoeLens/releases):

| System               | File                          |
| -------------------- | ----------------------------- |
| macOS, Apple silicon | `PoeLens-<version>-arm64.dmg` |
| macOS, Intel         | `PoeLens-<version>.dmg`       |
| Windows (64-bit)     | `PoeLens-Setup-<version>.exe` |

The builds are not signed with a developer certificate, so your system stops them the first time:

- **macOS (15 and newer):** open the app once and dismiss the warning, then go to System Settings → Privacy & Security and choose **Open Anyway**.
- **Windows:** when SmartScreen appears, choose **More info** → **Run anyway**.

### Updates

The app looks for a new release when it starts and every six hours after that.

- **Windows:** the update downloads in the background, then the app offers to restart. If you choose **Later**, it installs when you quit.
- **macOS:** the app says a new version is available, and **Download** opens its release page. Replace the app in Applications with the new one; its first launch needs **Open Anyway** again.

### Releasing a desktop version

1. Tag a commit on `main` with a version higher than the last release, and push the tag:

    ```sh
    git fetch origin
    git tag desktop-vX.Y.Z origin/main
    git push origin desktop-vX.Y.Z
    ```

2. The Desktop workflow (`.github/workflows/desktop.yml`) builds both systems, takes the version from the tag and creates a **draft** release with the installers and update files.
3. Check the draft on the Releases page and publish it. Nobody is offered the update before that.

Desktop releases are the repository's only full releases, because the app updates from GitHub's latest one. Publish anything else, such as a future Android APK, as a **prerelease**.

`npx nx run @poelens/web:package:mac` (or `package:win`, `package:linux`) builds the installers into `apps/web/release` without publishing them. No Linux build is released.

## Development

An Nx + Yarn 4 monorepo: `apps/backend` (Fastify API), `apps/web` (React web app and the Electron shell), `libs/shared` (Zod contracts). You need Node 20.19 or newer and Docker for the database. Yarn is pinned inside the repo, so it needs no installation: use `node .yarn/releases/yarn-4.17.1.cjs` wherever you would type `yarn`.

```sh
node .yarn/releases/yarn-4.17.1.cjs install
cp .env.example .env                       # optional: every value is also the default outside production
docker compose up -d postgres              # TimescaleDB on 127.0.0.1:5433
npx nx run @poelens/backend:migrate      # apply the migrations
npx nx serve @poelens/backend              # API on http://localhost:3100, docs at /docs
npx nx serve @poelens/web                  # web app on http://localhost:4300
npx nx run @poelens/web:serve:electron     # web dev server plus the desktop shell around it
```

The API answers `/health` with "degraded" while the database is not running, so you can start it without Docker.

Checks:

```sh
npx nx run-many -t lint typecheck          # lint and typecheck
npx nx format:check --all                  # formatting
npx nx run-many -t test                    # tests (builds @poelens/shared and the backend first)
```

See [CLAUDE.md](CLAUDE.md) for the conventions.

## Production

PoeLens runs on the home server next to reverie, the same way: host nginx and certbot in front, Docker Compose for the API and its database, and deploys over SSH. Every push to `main` deploys (see "Deploying from GitHub" below). The setup steps are each run once, by hand, on the server (or in GitHub).

| Piece                    | Where                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Checkout, env file, logs | `/opt/poelens` (`.env.production`, `deploy.log`)                                                                    |
| Web app (static files)   | `/opt/poelens/web`, served by nginx at https://poelens.com (`www.` redirects there)                                 |
| API                      | container `poelens-backend` on `127.0.0.1:3100`, proxied at https://api.poelens.com (reverie's backend holds 3000)  |
| Database                 | container `poelens-postgres` (TimescaleDB 2.32.1 on Postgres 17), volume `poelens_postgres_data`, no published port |
| Backups                  | `BACKUP_DIR` from `.env.production`, `/mnt/nas/poelens/backups` by default in the example                           |

### One-time setup

Needs on the server: Docker with Compose v2 (`docker compose version`), git, nginx 1.25.1 or newer (`nginx -v`; see the note in `config/nginx/poelens.com.conf` for older ones), certbot with its nginx plugin, and DNS for `poelens.com`, `www.poelens.com` and `api.poelens.com` pointing at the server (check with `dig +short poelens.com www.poelens.com api.poelens.com`). The user you run this as must be in the `docker` group, the same user reverie deploys as.

1. **Clone** the repo, which is public, to `/opt/poelens`:

    ```sh
    sudo mkdir -p /opt/poelens && sudo chown "$USER": /opt/poelens
    git clone https://github.com/ottojaa/PoeLens.git /opt/poelens
    ```

2. **Write the env file.** It holds the database password, so it never goes into git:

    ```sh
    cd /opt/poelens
    cp .env.production.example .env.production
    chmod 600 .env.production
    sed -i "s/CHANGE_ME/$(openssl rand -hex 24)/g" .env.production   # one password, in POSTGRES_PASSWORD and DATABASE_URL
    sed -i "s/^JWT_SECRET=.*/JWT_SECRET=$(openssl rand -hex 32)/" .env.production   # signs the access tokens; the API will not start without it
    sudo mkdir -p /mnt/nas/poelens/backups && sudo chown "$USER": /mnt/nas/poelens/backups   # or the BACKUP_DIR you chose in the file
    findmnt -T /mnt/nas/poelens/backups                                 # must show the NAS, not `/`: otherwise the dumps share the database's disk
    ```

    Check the file: `grep CHANGE_ME .env.production` prints nothing, `grep '^JWT_SECRET=.' .env.production` prints the line, and `CORS_ORIGIN`, `COLLECTOR_*` and `BACKUP_DIR` hold what you want. Every variable is described in the example file.

3. **First deploy.** It builds the image (a few minutes), starts the database, applies the migrations, starts the backend and publishes the web files. Nothing is dumped, because no database exists yet:

    ```sh
    bash /opt/poelens/scripts/deploy.sh
    ```

    The collector starts with the backend (`COLLECTOR_ENABLED=true`), so price history begins now. Follow it with `tail -f /opt/poelens/deploy.log`; afterwards `docker logs -f poelens-backend`, and check that the API answers: `curl -s http://127.0.0.1:3100/health`.

    **Your admin account.** Nobody can sign up without an invite, and the first one comes from the server. Once the deploy has applied the migrations, run:

    ```sh
    cd /opt/poelens
    docker compose -f docker-compose.prod.yml --env-file .env.production run --rm --no-deps backend node apps/backend/dist/apps/backend/src/services/auth/bootstrap-admin.js
    ```

    It prints a path such as `/invite/<token>`. Open it on the site (`https://poelens.com/invite/<token>`) and choose your email, name and password. The link works once and for 7 days; running the command again replaces it, and it refuses while an active admin exists. From then on you invite friends from the Admin page, and issue a password-reset link there for anyone who forgets theirs.

    If every admin is ever deactivated, the same command is the way back in: it issues a new admin invite. Register with an email that no deactivated account uses (they stay registered), then reactivate the old account from the Admin page.

4. **nginx.** Install both configs, which listen on port 80 only:

    ```sh
    cd /opt/poelens/config/nginx
    sudo cp poelens.com.conf api.poelens.com.conf /etc/nginx/sites-available/
    sudo ln -s /etc/nginx/sites-available/poelens.com.conf /etc/nginx/sites-enabled/
    sudo ln -s /etc/nginx/sites-available/api.poelens.com.conf /etc/nginx/sites-enabled/
    sudo nginx -t && sudo systemctl reload nginx
    ```

5. **Certificates.** One certificate for the three names; certbot adds the 443 blocks and the HTTP-to-HTTPS redirects to both files and renews on its own:

    ```sh
    sudo certbot --nginx -d poelens.com -d www.poelens.com -d api.poelens.com
    ```

    Check: `curl -s https://api.poelens.com/health` answers JSON, `curl -sI https://poelens.com` is `200`, and `curl -sI https://www.poelens.com` is a `301` to `https://poelens.com/`.

6. **Daily backup (cron).** Price history cannot be fetched again, and deploys alone are too rare to be a backup. Try it once, then add it to the crontab (`crontab -e`) of the same user:

    ```sh
    /opt/poelens/scripts/backup.sh            # writes BACKUP_DIR/poelens-daily-<UTC time>.dump
    ```

    ```cron
    17 3 * * * /opt/poelens/scripts/backup.sh >> /opt/poelens/backup.log 2>&1
    ```

    This keeps the newest 14 daily dumps. Deploys take their own `poelens-predeploy-*` dump first and keep the newest 7 of those, so neither prunes the other.

    **Space:** a dump is about as large as the database. Check it with `scripts/db.sh -c "SELECT pg_size_pretty(pg_database_size(current_database()))"`. The backup directory then needs roughly 21 times that (14 daily and 7 pre-deploy dumps), and the raw archive grows by a few GB a year, so give it tens of GB. A dump on the same disk as the database volume does not survive that disk dying, which is why `BACKUP_DIR` points at the NAS.

7. **Deploying from GitHub.** A key that can do nothing but deploy:

    ```sh
    ssh-keygen -t ed25519 -N '' -C poelens-deploy -f ~/poelens-deploy   # on any machine; keep the private half secret
    ```

    On the server, add one line to `~/.ssh/authorized_keys` for the user that owns `/opt/poelens`: the public key (`~/poelens-deploy.pub`) with this prefix, all on one line. Whatever the client asks for, the server then runs the deploy script:

    ```text
    command="bash /opt/poelens/scripts/deploy.sh",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA... poelens-deploy
    ```

    In the repo's Settings, Secrets and variables, Actions, add: `SSH_HOST` (the server's address as GitHub reaches it), `SSH_PORT` (`22` unless changed), `SSH_USER` (the user above) and `SSH_PRIVATE_KEY` (the whole private key file). Delete the local key files afterwards. From then on every push to `main` deploys it, and Actions, Deploy, Run workflow (or `gh workflow run deploy.yml`) re-deploys `main` by hand. The script takes a lock (`/opt/poelens/deploy.lock`), so a deploy started while another is running stops with a message instead of racing it.

### Describe a panel (optional)

The dashboard editor can build a panel from a sentence ("Chaos/Vaal and Annul/Exalt ratios"). The API runs Claude Code (`claude -p`, installed in the image at a pinned version) on **your own** Claude subscription, and only for **your** account: nobody else sees the box or can call it, admins included. Claude gets the PoeLens tools for that one panel and nothing else: no shell, no files, an empty working folder. Its result lands in the editor unsaved, so Done keeps it and Cancel or Undo drops it. With either variable below unset, the feature does not exist.

1. On your own machine (not the server), with Claude Code installed and your Claude subscription (Pro, Max or higher), run `claude setup-token`. It prints a token that lasts a year, once; copy it.
2. On the server, put it and your PoeLens account's email in the env file:

    ```sh
    cd /opt/poelens
    sed -i "s|^CLAUDE_CODE_OAUTH_TOKEN=.*|CLAUDE_CODE_OAUTH_TOKEN=<the token>|" .env.production
    sed -i "s|^DESCRIBE_OWNER_EMAIL=.*|DESCRIBE_OWNER_EMAIL=<your email>|" .env.production
    ```

    (An env file from before this feature has neither line: add both, as in `.env.production.example`.)

3. Redeploy (Run workflow, or `bash /opt/poelens/scripts/deploy.sh`), sign in, edit a dashboard and add a panel: the box is at its top.

The token is your login: keep it only in `.env.production`. To switch the feature off, empty either line and redeploy. Never put anyone else's token here, and leave `ANTHROPIC_API_KEY` unset (the server never passes it to Claude Code).

### Everyday deploys

Merging to `main` deploys: the workflow runs `bash /opt/poelens/scripts/deploy.sh` on the server. To re-deploy without a new commit, use Run workflow or run that script on the server. In order, it:

1. resets the checkout to `origin/main` and builds the images (the running site is untouched);
2. dumps the database (`poelens-predeploy-*`), aborting the deploy if the dump fails;
3. starts the database and **applies the migrations before the new backend starts**, so a collector never polls against an old schema. The old backend runs against the new schema for a few seconds, so a migration must not remove what the running code still reads (see the database-conventions skill);
4. starts the backend and waits for its health check (any HTTP 200 from `/health`, even `degraded`; a backend that never answers fails the deploy);
5. only then swaps in the new web files.

A deploy that fails stops at that step and prints why; `/opt/poelens/deploy.log` has the whole run. The script file itself is replaced by the reset, so a change to `deploy.sh` takes effect on the deploy after the one that brought it in.

Useful commands, from `/opt/poelens`:

```sh
./scripts/db.sh                                   # psql in the database
./scripts/db.sh -c "SELECT count(*) FROM prices"
docker logs --tail 100 -f poelens-backend
docker compose -f docker-compose.prod.yml --env-file .env.production ps
```

The build also emits `reparse.js` next to `migrate.js` (`apps/backend/dist/apps/backend/src/db/`) once the collector has one. Run it the way deploys run migrations:
`docker compose -f docker-compose.prod.yml --env-file .env.production run --rm --no-deps backend node apps/backend/dist/apps/backend/src/db/reparse.js`.

New poe.ninja categories are tracked without a release. Once a day, after a price cycle, the collector reads the item groups of GGG's trade site, asks poe.ninja for each group it doesn't track yet, and starts tracking the ones that have prices. `docker logs poelens-backend` says `New category tracked: ...` when it adds one. Two kinds are not found this way and need an entry in `BUILT_IN_CATEGORIES` (`libs/shared/src/domain/categories.ts`): a new category of uniques, and one that poe.ninja names differently from GGG. For the second kind the log warns `No tracked category has any item of GGG's trade group ...`; it does so daily for groups poe.ninja doesn't cover either, such as waystones.

The same read gives the currencies' pictures, which browsers load from GGG's image host. Until the first ones are stored it is repeated hourly. An item GGG's list has no picture for shows its first letter.

Prices that were not collected fill themselves in. When a currency-exchange category starts being tracked after the league did, the backend reads the missing hours from GGG's public exchange history, one file every five seconds at most, starting five minutes after boot and checking again hourly. It needs the game data below for the item ids. `/health` shows how far it is (`services.collector.backfill`: hours done, left and failed), the log has a line per league and category after each pass, and a restart carries on where it stopped. To see each hour: `./scripts/db.sh -c "SELECT league, category, status, count(*), sum(price_rows) FROM price_backfill_hours GROUP BY 1, 2, 3 ORDER BY 1, 2, 3"`. Backfilled prices have the source `ggg.currency-exchange`.

PoE2 game data for the MCP tools (gems, quest rewards, areas, ascendancies) loads by itself when `GAME_DATA_ENABLED=true`: a minute after the backend starts and then daily (after a failed load in an hour, then two, four and so on up to a day), it checks for a new patch and, when there is one, reads the game's tables from GGG's patch CDN (about 230 MB, and about 600 MB of memory for a minute). To load now, for example the first time: `docker exec poelens-backend node apps/backend/dist/apps/backend/src/collector/game-data/load.js` (add `--force` to reload the same patch). It prints what it loaded, or why it kept the previous data; `get_game_data_version` over MCP shows the patch in use.

To give the database more memory or CPUs than the first start tuned it for (`TS_TUNE_MEMORY`, `TS_TUNE_NUM_CPUS` are read only when the volume is first created), run `docker exec poelens-postgres timescaledb-tune --yes --memory 4GB --cpus 4 --conf-path /var/lib/postgresql/data/postgresql.conf`, then `docker restart poelens-postgres`.

### Restoring a backup

A TimescaleDB database has to be restored with its extension in "restore mode": create the database, create the extension, call `timescaledb_pre_restore()`, run `pg_restore`, call `timescaledb_post_restore()`. Do it inside the database container, which is the same pinned image the dump came from (restoring into a different TimescaleDB version can fail). A dump written by `pg_dump` prints a warning about circular foreign keys on `continuous_agg`; that is TimescaleDB's own catalog and is harmless in a full restore.

Rehearse a restore into a scratch database first. It is safe to do at any time and touches nothing else:

```sh
cd /opt/poelens
DUMP=/mnt/nas/poelens/backups/poelens-daily-<time>.dump     # the dump to restore
DB=poelens_restore                                          # a scratch name, so the live database is untouched
dbexec() { docker exec -i -e DB="$DB" poelens-postgres sh -c "$1"; }   # runs a command in the database container

dbexec 'createdb -U "$POSTGRES_USER" "$DB"'
dbexec 'psql -U "$POSTGRES_USER" -d "$DB" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS timescaledb" -c "SELECT timescaledb_pre_restore()"'
dbexec 'pg_restore -U "$POSTGRES_USER" -d "$DB"' <"$DUMP"
dbexec 'psql -U "$POSTGRES_USER" -d "$DB" -v ON_ERROR_STOP=1 -c "SELECT timescaledb_post_restore()"'

dbexec 'psql -U "$POSTGRES_USER" -d "$DB" -c "SELECT count(*) FROM prices"'   # compare with the live database
dbexec 'dropdb -U "$POSTGRES_USER" "$DB"'                                      # tidy up
```

A real restore (the volume is lost or the data is damaged) runs the same four steps on the live database, with the backend stopped. On a lost volume the first deploy has already created an empty database and applied the migrations, so the live database is dropped and created fresh either way:

```sh
cd /opt/poelens
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"
DUMP=/mnt/nas/poelens/backups/poelens-daily-<time>.dump
dbexec() { docker exec -i poelens-postgres sh -c "$1"; }

$COMPOSE up -d --wait postgres
$COMPOSE stop backend
dbexec 'psql -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE \"$POSTGRES_DB\" WITH (FORCE)" -c "CREATE DATABASE \"$POSTGRES_DB\""'
dbexec 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS timescaledb" -c "SELECT timescaledb_pre_restore()"'
dbexec 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <"$DUMP"
dbexec 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "SELECT timescaledb_post_restore()"'
$COMPOSE run --rm --no-deps backend node apps/backend/dist/apps/backend/src/db/migrate.js   # the dump may predate the deployed code
$COMPOSE up -d --wait backend
```

---

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
