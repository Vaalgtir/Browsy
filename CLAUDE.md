## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- graphify-out/ is gitignored: it is missing after a clone and stale after a pull. At the start of every session, and after every pull or merge, run `graphify update .` (AST-only, no API cost) before anything else.
- Before any development work (feature, fix, refactor), query the graph first to locate the code involved; never start from raw grep or file browsing.
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.

## Changelog et versions

- Chaque changement visible par l'utilisateur ajoute une ligne dans `CHANGELOG.md`, sous `## [Non publié]`, dans la bonne rubrique : `### ⚠️ Changements cassants`, `### Ajouts`, `### Modifications` ou `### Corrections`.
- Est **cassant** tout ce qui modifie le format de `browsy-state.json` ou du profil, retire un réglage ou une fonction, change un raccourci par défaut, ou demande une action manuelle après la mise à jour. En cas de doute, le classer cassant : l'app l'affiche en tête avant la mise à jour.
- **Jamais de mention d'Arc** (ni « façon Arc », ni « Air Traffic Control », ni « Little Arc ») dans les lignes du changelog ni dans le site vitrine (`site/`) : le site affiche le changelog publié, et la mention poserait un problème juridique. Décrire la fonctionnalité elle-même (ex. « routage des liens », « import depuis un autre navigateur »). Un test le vérifie.
- Publier une version : renommer `## [Non publié]` en `## [x.y.z] — AAAA-MM-JJ`, rouvrir un `## [Non publié]` vide au-dessus, et passer `package.json` (et `package-lock.json`, via `npm version x.y.z --no-git-tag-version`) à `x.y.z`. La CI échoue si la version n'a pas sa section. Une fois le tout mergé sur `main`, lancer `npm run release` depuis le Mac : il compile `origin/main` dans un clone temporaire et publie la release GitHub (`DRY_RUN=1` pour tout faire sauf publier). La publication redéploie le site via la CI. La CI ne compile plus la release : les runners macOS de GitHub restent parfois plus de 15 min en file d'attente.
