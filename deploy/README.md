# Déploiement du site vitrine

Le site [browsy.doug-apes.fr](https://browsy.doug-apes.fr) est un site statique (Vite + React), servi par nginx dans un conteneur, sur le Coolify du serveur `37.187.113.57`.

## Architecture

```
Cloudflare (proxy, TLS Full strict) → Traefik (Coolify, Let's Encrypt) → conteneur site (nginx, port 80)
```

- [site/Dockerfile](../site/Dockerfile) : build Vite avec la racine du dépôt comme contexte (le site lit `package.json` pour la version, `CHANGELOG.md` et `src/shared/changelog.ts`), puis nginx.
- [site/nginx.conf](../site/nginx.conf) : `/healthz`, cache long sur `/assets/`, `install.sh` en `text/plain` sans cache.
- [docker-compose.yml](docker-compose.yml) : le compose de production, sans port publié (Traefik joint le conteneur par le réseau de Coolify).
- [../compose.yml](../compose.yml) : le même service en local, publié sur `127.0.0.1:8095` (`BROWSY_SITE_PORT` pour en changer). Lancement en un clic : [../start-site.command](../start-site.command).

Aucune donnée, aucun secret, aucune variable d'environnement : rien à sauvegarder.

Les fichiers téléchargés (zip de Browsy, empreintes, changelog) ne sont pas sur le serveur : ils sont joints aux [releases GitHub](https://github.com/Vaalgtir/Browsy/releases), que le site, le script `install.sh` et l'application lisent directement.

## Coolify

- Projet « Browsy », application de type Docker Compose, branche `main`.
- `base_directory` : `/deploy`, `docker_compose_location` : `/docker-compose.yml` (les chemins relatifs du compose partent du dossier de base, d'où `context: ..`).
- Domaine du service `site` : `https://browsy.doug-apes.fr`.
- Source : dépôt GitHub via une clé de déploiement en lecture seule.
- **Auto-deploy coupé** : seule la CI déclenche un déploiement, après les vérifications.

DNS (Cloudflare) : enregistrement `A browsy → 37.187.113.57`, proxifié (nuage orange).

## CI

[.github/workflows/ci-deploy.yml](../.github/workflows/ci-deploy.yml), à chaque push sur `main` :

1. **Vérifications** (macOS) : typecheck, tests, présence de la version dans `CHANGELOG.md`, build du site.
2. **Release** : si le tag `v<version>` n'existe pas, compilation de Browsy.app et release GitHub (`Browsy-mac-arm64.zip`, `Browsy-<version>-mac-arm64.zip`, leurs `.sha256`, `CHANGELOG.md`, notes tirées du changelog).
3. **Déploiement**, seulement si une release vient d'être publiée ou si le push touche `site/`, `deploy/docker-compose.yml` ou `src/shared/changelog.ts` (lancement manuel : toujours) : appel de l'API Coolify, attente de la fin, puis `GET /healthz` sur le domaine.

Environnement GitHub `production` :

| Nom | Type | Contenu |
|---|---|---|
| `COOLIFY_URL` | secret | URL de l'API Coolify |
| `COOLIFY_APP_UUID` | secret | UUID de l'application |
| `COOLIFY_TOKEN` | secret | token Coolify avec les droits `read` + `deploy` |
| `APP_DOMAIN` | variable | `browsy.doug-apes.fr` |

## Publier une nouvelle version de Browsy

Voir la section « Changelog et versions » du [README](../README.md#changelog-et-versions) : on renomme `## [Non publié]` en `## [x.y.z] — date`, on lance `npm version x.y.z --no-git-tag-version`, et on fusionne sur `main`.

## Retour arrière

- **Site** : Coolify › Browsy › Deployments, choisir un déploiement précédent, puis « Redeploy ».
- **Application** : supprimer la release fautive sur GitHub (`gh release delete vx.y.z --cleanup-tag`) ; la release précédente redevient `latest`. Les apps déjà mises à jour restent sur la version supprimée : publier un correctif (version supérieure).
