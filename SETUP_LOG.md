# Setup log

Docker build failures while bringing the Adbrew test stack up, and the Dockerfile change that fixed each one. Warnings that did not stop the build are listed at the bottom.

Base image checked with `docker run --rm python:3.8 cat /etc/os-release`: Debian GNU/Linux 12 (bookworm). The Dockerfile was written when `python:3.8` was an older Debian.

## 1. `mongodb-org` failed: `libssl1.1` is not installable

**When:** `docker compose build`, step `RUN apt-get install -y mongodb-org` (Dockerfile around the MongoDB install).

**Error:**

```
mongodb-org-mongos : Depends: libssl1.1 (>= 1.1.0) but it is not installable
mongodb-org-server : Depends: libssl1.1 (>= 1.1.0) but it is not installable
mongodb-org-shell  : Depends: libssl1.1 (>= 1.1.0) but it is not installable
E: Unable to correct problems, you have held broken packages.
exit code: 100
```

**Why:** MongoDB 4.4 packages from the Debian Buster repo were built against OpenSSL 1.1. Debian 12 only ships OpenSSL 3, so `apt` can see the MongoDB packages but cannot install their `libssl1.1` dependency.

**Change:** Before `apt-get install -y mongodb-org`, download and install the Debian 11 library package:

```
wget https://deb.debian.org/debian/pool/main/o/openssl/libssl1.1_1.1.1w-0+deb11u1_amd64.deb
dpkg -i libssl1.1_1.1.1w-0+deb11u1_amd64.deb
```

**Result:** `mongodb-org` installed (about 29s). `yarn` installed on the next step.

## 2. `easy_install pip` failed: command not found

**When:** Next build, step `RUN easy_install pip`.

**Error:**

```
/bin/sh: line 1: easy_install: command not found
exit code: 127
```

**Why:** `easy_install` came from old setuptools. It is not on `python:3.8` anymore. Pip is already installed in the official Python image, so this line is only there to make sure pip exists.

**Change:** The official image already has pip. First attempt was `python -m pip install --upgrade pip`, which installed pip 25.0.1. That upgrade is what caused error 3 below, so the line is now:

```
RUN python -m pip install --upgrade "pip<24.1"
```

**Result:** Pip installs. The requirements install then failed until pip was capped (error 3).

## 3. `pip install -r requirements.txt` failed on `celery==5.0.5`

**When:** Same build, last Dockerfile step, after pip was upgraded to 25.0.1.

**Error:**

```
WARNING: Ignoring version 5.0.5 of celery since it has invalid metadata:
Requested celery==5.0.5 ... has invalid metadata: Expected matching RIGHT_PARENTHESIS for LEFT_PARENTHESIS, after version specifier
    pytz (>dev)
Please use pip<24.1 if you need to use this version.
ERROR: No matching distribution found for celery==5.0.5
exit code: 1
```

**Why:** `src/requirements.txt` pins Celery 5.0.5 from 2020. Its package metadata is invalid (`pytz (>dev)`). Pip 24.1 and newer refuse to install it. Pip 23, which came with the image, still accepts it. Celery is not used by the TODO API, but the Dockerfile installs the whole requirements file, so the pin has to stay installable.

**Change:** Cap pip in the Dockerfile at `pip<24.1` (see error 2). `requirements.txt` was not edited.

**Result:** `docker compose build` completed. Images `adb_test-api`, `adb_test-app`, and `adb_test-mongo` were built. Names differ from the README (`adbrew_test_*`) because Compose names the image from the folder, `adb_test`. Container names are still `api`, `app`, and `mongo`.

## 4. `yarn start` failed: `postcss/lib/tokenize` is not exported

**When:** After `docker compose up -d`. `yarn install` finished (`Done in 250.69s`). `react-scripts start` then crashed. The two `unmet peer dependency` lines before that are warnings and did not stop install.

**Error:**

```
Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './lib/tokenize' is not defined by "exports" in /src/app/node_modules/postcss-safe-parser/node_modules/postcss/package.json
Node.js v18.20.4
error Command failed with exit code 1.
```

**Why:** `react-scripts` 4.0.1 depends on `postcss-safe-parser`, whose first lines are `require('postcss/lib/tokenize')`, `require('postcss/lib/comment')`, and `require('postcss/lib/parser')`. Yarn installed PostCSS 8.1.9 for that package. Its `exports` map only publishes the package root, plus an old folder pattern (`"./": "./"`) that Node 17+ ignores. Debian 12's `nodejs` (pulled in by `apt-get install yarn`) is Node 18.20.4, so Node refuses the internal path. On Node 16 this was only a deprecation warning.

**Change:**

- `src/app/package.json`: Yarn resolution `postcss-safe-parser/postcss` set to `8.5.34`, so only the copy under `postcss-safe-parser` is meant to move. The PostCSS 7 copies used by the rest of `react-scripts` stay as they are.
- `src/app/yarn.lock`: removed the pinned `postcss@^8.1.0` → 8.1.9 entry. A container restart with the resolution alone printed `success Already up-to-date` and kept 8.1.9. After the lockfile entry was removed, `yarn install` fetched PostCSS 8.5.34 (about 309s) and saved the lockfile. 8.5.34's `exports` includes `./lib/tokenize`, `./lib/comment`, and `./lib/parser`. Yarn 1 did not honor the selective resolution as a hard pin; the lockfile is what actually selects 8.5.34. Do not delete `yarn.lock`, or Yarn may resolve `^8.1.0` to some later 8.x that drops those paths again.
- `docker-compose.yml` `app` service: `NODE_OPTIONS=--openssl-legacy-provider`. Webpack 4 (inside `react-scripts` 4) hashes with MD4. Node 18's OpenSSL 3 rejects that and the next crash after this PostCSS error is `error:0308010C:digital envelope routines::unsupported`. The flag turns the old algorithm back on for this dev server.

**Result:** After the lockfile update, `yarn start` got past the PostCSS crash. Webpack printed `Compiled with warnings.` The warning is an unused `logo` import in `src/app/src/App.js`, which does not stop the dev server. `http://localhost:3000` returns 200. `http://localhost:8000/todos` still returns `{}` because the TODO view is not implemented yet. `npx browserslist` "caniuse-lite is outdated" is a warning, not a failure.

## Note: `ADBREW_CODEBASE_PATH` must be set in the same terminal

`docker-compose.yml` mounts `${ADBREW_CODEBASE_PATH}` into the containers. Compose reads that variable when you run `docker compose build` or `docker compose up`, even though the build itself only uses the Dockerfile.

If the variable is missing, Compose stops immediately:

```
The "ADBREW_CODEBASE_PATH" variable is not set. Defaulting to a blank string.
invalid spec: :/src: empty section between colons
```

PowerShell, from the repo root (a new terminal does not keep the variable):

```
$env:ADBREW_CODEBASE_PATH = "e:\lets get hired\Assignments\adb_test\src"
```

## Warnings (build continued)

These printed during the build and did not fail it.

| Warning | Meaning |
|---|---|
| `the attribute version is obsolete` | `version: '2'` in `docker-compose.yml` is ignored by current Compose. Safe to leave. |
| `LegacyKeyValueFormat: ENV key=value` | Old `ENV NAME value` syntax. Still works. |
| `UndefinedVar: $PYTHONPATH` | `ENV PYTHONPATH=$PYTHONPATH:/src/` runs at build time, when `PYTHONPATH` is empty. It still becomes `/src/`. |
