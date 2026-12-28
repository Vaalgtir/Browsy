# Changelog

Toutes les évolutions notables de Browsy sont consignées ici. Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et les numéros de version suivent le [versionnage sémantique](https://semver.org/lang/fr/).

Les **changements cassants** (rubrique « ⚠️ Changements cassants ») demandent une action ou modifient un comportement existant : format des données du profil, réglage retiré, raccourci par défaut changé… Ils sont mis en avant dans l'application avant chaque mise à jour.

## [Non publié]

## [0.5.0] — 2026-12-28

### Ajouts

- Position : nouveau choix « Autoriser sans transmettre », dans Réglages › Sites et dans le menu des contrôles du site. Le site se croit autorisé, mais sa demande reste sans réponse et il ne reçoit jamais la position. Certains sites attendent alors plus longtemps avant de s'afficher.

## [0.4.0] — 2026-12-28

### Ajouts

- Autorisations par site : le menu des contrôles du site affiche toujours la caméra, le micro, la position, les notifications et le presse-papiers, même si le site n'a encore rien demandé. Chacune se règle sur « Demander », « Autoriser » ou « Bloquer ».
- Réglages › Sites : la liste de tous les sites dont une autorisation a été réglée, avec recherche, modification, oubli d'un site et ajout d'un site à l'avance.

### Modifications

- La caméra et le micro se règlent séparément. Les accords déjà donnés pour les deux à la fois sont conservés.

## [0.3.0] — 2026-12-28

### Ajouts

- Temps d'écran : Browsy mesure le temps passé sur chaque site, en séparant l'usage actif (clavier, souris ou vidéo regardée) du temps inactif. Réglages › Temps d'écran affiche le bilan par semaine ou par jour et les sites les plus utilisés. Les relevés restent sur le Mac, 1 an par défaut (durée réglable), et la navigation privée n'est pas suivie.
- Limites par site : le menu des contrôles du site fixe une durée par jour pour un domaine. Une fois le temps écoulé, la page est bloquée jusqu'à minuit, avec un bouton pour ajouter 15 minutes.

### Corrections

- Position : les sites autorisés à connaître la position la reçoivent enfin. Browsy n'en demandait jamais l'accord à macOS, et ces sites attendaient sans réponse (jusqu'à 30 secondes de chargement sur certains). macOS affiche sa demande la première fois ; en cas de refus, le site en est informé tout de suite.
- Vidéos en plein écran : le clavier reste sur le lecteur à l'entrée et à la sortie du plein écran. Avant, la page perdait le focus et les raccourcis du lecteur (Espace, flèches) pouvaient ne plus répondre.

## [0.2.2] — 2026-12-25

### Ajouts

- Favoris et onglets épinglés : le clic droit propose « Remplacer l'URL par la page actuelle » quand l'onglet a quitté son adresse d'origine. La page affichée devient la nouvelle adresse.

### Corrections

- Barre latérale : quand il y a trop de Spaces pour la largeur, leurs icônes en bas défilent à la molette ou au trackpad, et celle du Space actif reste visible. Avant, celles qui dépassaient étaient inaccessibles.

## [0.2.1] — 2026-12-24

### Ajouts

- Mini-fenêtre : une flèche à côté d'« Ouvrir dans… » permet de choisir le Space où ouvrir la page.

### Modifications

- Mini-fenêtre redessinée : couleurs du Space proposé, adresse centrée (un clic copie le lien) et page posée sur une carte arrondie.

### Corrections

- Les extensions peuvent copier dans le presse-papier : leurs boutons « Copier » fonctionnent, sans redemander l'autorisation à chaque lancement.
- La page retrouve le clavier quand on revient sur Browsy depuis une autre application ou qu'un popup d'extension se ferme. Avant, la barre latérale le gardait : la page se croyait inactive, ce qui pouvait bloquer la copie et certaines extensions.
- ⌘W ferme la barre de commande quand elle est ouverte (ou l'aperçu, le menu ou la boîte de dialogue affichés) et ramène à l'onglet en cours. Avant, il fermait l'onglet caché derrière.
- Onglets épinglés et favoris (portail Azure notamment) : quand le site redirige de lui-même vers sa page de connexion, au rechargement par exemple, la redirection reste dans l'onglet. Elle s'ouvrait par-dessus la page et laissait l'onglet blanc.
- Les onglets qu'un site ouvre vides avant d'y charger une page ne restent plus blancs.
- Une page dont le chargement a échoué ou qui a planté est rechargée quand on revient sur son onglet, au lieu de rester blanche.
- Mini-fenêtre : la page s'ouvre dans le Space proposé, et non plus dans le premier Space du même profil.
- Double-cliquer sur un fichier HTML ou PDF dans le Finder l'ouvre dans une mini-fenêtre. Browsy se lançait sans rien afficher.
- ⌘W ferme la mini-fenêtre, les réglages ou une popup quand ils sont au premier plan, au lieu d'un onglet de la fenêtre principale.

## [0.2.0] — 2026-12-22

### ⚠️ Changements cassants

- Les cookies sont chiffrés sur le disque, avec une clé gardée dans le trousseau de macOS. Vos connexions sont conservées, mais revenir ensuite à une version précédente de Browsy vous déconnecterait de vos sites. Après une mise à jour, macOS peut demander l'accès à « Browsy Safe Storage » : saisissez le mot de passe de votre session et choisissez « Toujours autoriser ».
- L'autorisation d'ouvrir une application externe vaut pour un seul type de lien par site, et la demande nomme l'application concernée. Avant, l'accord donné à un site valait pour toutes les applications. Les réponses déjà mémorisées sont oubliées : Browsy reposera la question.

### Ajouts

- Avant d'installer une extension depuis le Chrome Web Store, Browsy affiche les accès qu'elle demande (sites, cookies, historique…) et attend votre accord.

### Modifications

- Le titre d'un onglet épinglé dont on a quitté l'adresse d'origine s'affiche dans la couleur normale du texte, et non plus en gris.
- Les dossiers se déplacent par glisser-déposer parmi les onglets épinglés : on peut les réordonner, les ranger dans un autre dossier ou les en sortir.
- Fermer l'onglet actif ramène à l'onglet utilisé juste avant, et non plus à son voisin dans la liste.
- Une mise à jour publiée sans empreinte SHA-256 est refusée. Avant, elle s'installait sans vérification.
- L'application installée ignore les options de débogage de Node.js, qui permettaient à un autre programme du Mac d'exécuter du code à travers Browsy.

## [0.1.7] — 2026-12-22

### Corrections

- La connexion à Google fonctionne en navigation privée. Avant, Google la refusait avec « Ce navigateur ou cette application ne sont peut-être pas sécurisés ».

## [0.1.6] — 2026-12-22

### Modifications

- Les demandes d'autorisation des sites (caméra, micro, position, cookies…) s'affichent dans un pop-up intégré sous la barre d'adresse, aux couleurs du Space, et non plus dans une fenêtre macOS. Le pop-up attend sur l'onglet qui a fait la demande et revient quand on y retourne ; Échap refuse sans mémoriser.
- Les confirmations « Supprimer le Space », « Supprimer le profil » et le résultat de « Rechercher les mises à jour » s'affichent dans une boîte de dialogue de Browsy, au centre de la fenêtre (ou des Réglages), et non plus dans une fenêtre macOS.

### Corrections

- Les sites qui demandent la caméra, le micro, la position ou le presse-papiers affichent de nouveau la demande d'autorisation. Avant, ils voyaient ces accès comme déjà bloqués (la visio affichait « caméra bloquée ») et ne posaient jamais la question.

## [0.1.5] — 2026-12-22

### Ajouts

- La barre de recherche (⌘T) complète directement l'adresse des sites que vous visitez le plus : taper « in » propose instagram.com, la fin de l'adresse étant sélectionnée. Entrée ouvre le site, Tab ou → accepte la complétion, Retour arrière ou Échap l'annule et ⌥Entrée recherche le texte tapé. Les sites fréquentés remontent aussi en tête des suggestions, toutes pages confondues.
- Browsy vérifie aussi que son Chromium est à jour : au lancement, toutes les 6 heures et à chaque « Rechercher les mises à jour », il compare le Chromium embarqué aux dernières releases stables d'Electron. Si l'une d'elles apporte un Chromium plus récent (et ses correctifs de sécurité), une pop-up le signale, et Réglages › À propos affiche la version embarquée, celle disponible et la dernière version stable de Chrome.

## [0.1.4] — 2026-12-21

### Modifications

- Le sélecteur ⌃Tab ne montre plus que les 5 onglets les plus récemment utilisés (l'onglet actuel compris).

## [0.1.3] — 2026-12-21

### Ajouts

- ⌃Tab affiche un sélecteur d'onglets comme ⌘Tab sous macOS : miniatures des onglets du Space, du plus récemment utilisé au plus ancien. Tant que ⌃ reste enfoncé, Tab déplace la surbrillance (⇧ la fait reculer) ; relâcher ⌃ ouvre l'onglet choisi, Échap annule, un clic choisit directement. Un appui bref revient toujours à l'onglet précédent sans afficher le sélecteur.

## [0.1.2] — 2026-12-21

### Ajouts

- Quand un téléchargement démarre, son icône part de l'endroit cliqué dans la page et file jusqu'au bouton Library, qui rebondit à son arrivée.

### Corrections

- ⌃Tab parcourt les onglets du Space du plus récemment utilisé au plus ancien : un appui revient à l'onglet précédent, ⌃ maintenu et Tab répété remonte plus loin, ⌃⇧Tab repart dans l'autre sens. ⌥⌘↓ / ⌥⌘↑ suivent toujours l'ordre de la sidebar.

## [0.1.1] — 2026-12-21

### Modifications

- Icônes d'action plus grandes (barre du haut, sidebar, réglages) et zones de clic élargies, à l'échelle de macOS ; les favicons gardent leur taille.
- Icônes de dossier redessinées, avec une variante ouverte quand le dossier est déplié.
- Police des raccourcis (Réglages › Raccourcis) un peu plus épaisse.
- En Developer Mode, l'URL se modifie directement dans la barre au-dessus de la page, sans passer par la barre de commande (Entrée pour valider, Échap pour annuler).

### Corrections

- En plein écran, le bouton de sidebar se cale à gauche au lieu de laisser la place des boutons de fenêtre.
- Quitter avec ⌘Q n'affiche plus d'erreur « Object has been destroyed ».
- Une vidéo en plein écran (touche F sur YouTube…) occupe toute la fenêtre : la sidebar et les boutons de fenêtre disparaissent, que la sidebar soit masquée ou non.

## [0.1.0] — 2026-12-21

Première version téléchargeable.

### Ajouts

- Version compilée publiée sur GitHub à chaque nouvelle version, et site de présentation sur [browsy.doug-apes.fr](https://browsy.doug-apes.fr).
- Mise à jour depuis l'application : vérification au lancement puis toutes les 6 heures, pop-up en bas à gauche, téléchargement et réinstallation à l'emplacement actuel de l'application.
- Réglages › À propos : version installée, emplacement, recherche de mises à jour et historique des versions.
- Licence MIT : Browsy est open source.
- Sidebar verticale : Spaces avec thème et icône, Favorites, onglets épinglés rangés en dossiers, onglets du jour archivés automatiquement, archive consultable.
- Command bar (⌘T, ⌘L) avec suggestions de l'historique et des onglets ouverts, choix du moteur de recherche.
- Split View, Peek, mini-fenêtre, routage des liens venus des autres applications, Picture-in-Picture automatique.
- Profils isolés, extensions du Chrome Web Store, identité Chrome, permissions par site.
- Developer Mode, DevTools, copie de l'URL (en Markdown, ou en QR code d'un second ⇧⌘C).
- Raccourcis personnalisables, thème par Space, import depuis un autre navigateur, réinitialisation complète.
- Fenêtre principale restaurée par macOS au relancement.
