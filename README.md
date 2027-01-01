# GTA CABA

Un monde ouvert à la GTA dans les **rues réelles de Buenos Aires**, jouable dans le navigateur. Le premier quartier est **Almagro**, avec une bande d'environ 200 m autour.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # physique, collisions, géographie
npm run build    # site statique dans dist/
```

## Commandes

| Touche | Action |
| --- | --- |
| ZQSD, WASD ou flèches | marcher, conduire |
| Souris, molette | regarder, zoomer |
| Maj | courir |
| Espace | sauter, frein à main |
| F | monter, descendre ; à un arrêt, prendre le colectivo ; à bord, demander l'arrêt |
| 1, 2 | dans un taxi : conduire, ou être conduit (on choisit alors sa destination sur le plan) |
| M | plan du quartier (un clic y téléporte ; en taxi, il change la destination) |
| T | avancer l'heure de 2 h |
| C | changer le temps qu'il fait |
| G | qualité d'image : basse, moyenne, haute |

Véhicules : voiture, taxi porteño, vélo, moto, camion, colectivo. Un de chaque attend au point de départ, devant le café Las Violetas (Rivadavia et Medrano). Les véhicules garés ou en circulation se conduisent aussi.

Rien ne se traverse : murs, arbres, mobilier, véhicules et passants résistent, et un choc violent cabosse la carrosserie, tord la direction, use le moteur et blesse. Un véhicule sous 15 % ne roule plus que difficilement, à 0 % son moteur est mort.

Attendre à un arrêt fait venir un colectivo d'une des lignes qui le desservent. On y voyage assis, côté fenêtre ; la souris tourne la tête.

Le temps change tout seul, toutes les deux à quatre minutes : beau temps, nuages, pluie, orage, puis pampero (vent froid du sud-ouest après l'orage) ou sudestada (vent du sud-est et longue pluie). La pluie mouille les rues, forme des flaques (surtout dans les caniveaux, le long des trottoirs) et réduit l'adhérence ; le vent penche les arbres et déporte surtout les deux-roues. Les éclairs sont supprimés si le système demande de réduire les animations.

La qualité d'image commence à « haute » et baisse d'elle-même si la machine ne suit pas, tant qu'on n'a pas choisi avec G.

## Ce qui est réel, ce qui ne l'est pas

| Élément | Origine |
| --- | --- |
| Tracé, nom, classe et sens des rues, voies ferrées, parcs | OpenStreetMap, via Overture Maps |
| Passages piétons, feux, stations Ecobici, bouches de subte | OpenStreetMap (position ramenée au trottoir le plus proche) |
| Lignes de colectivos : numéros, tracés, ordre et place des arrêts | Horaires officiels (GTFS, Ville de Buenos Aires), **état de 2019** : 45 lignes, 85 tracés, 294 arrêts. Deux tracés (ligne 2 vers Lomas del Mirador, ligne 15 vers Valentín Alsina) sont écartés, car des sens de rue ont changé |
| Couleurs des lignes | Deux couleurs par ligne, d'après leur fiche sur Wikipédia en espagnol ; **inventées** pour les lignes 96, 106, 112, 151 et 181, sans fiche exploitable. Le 165 reprend celles du 164. La disposition des bandes est **générique** |
| Bas de caisse bleu des lignes internes à la Ville | Règle réelle de 2025 (résolution 4/SECT/25) ; teinte approchée |
| Fréquence des colectivos | Lignes plus ou moins fréquentes selon les horaires ; heures de passage **inventées** |
| Emprise au sol des bâtiments | Google Open Buildings, OpenStreetMap, Microsoft ; 1 578 contours vus du ciel débordaient sur la rue et ont été **rognés** |
| Enseignes des commerces | Overture Places, placées sur la façade la plus proche |
| Arbres : position, espèce, hauteur | Recensement de l'arbolado de la Ville (rues 2017-2018, parcs), environ 12 000 |
| Nombre d'étages | Relevé d'usage du sol de la Ville (2022-2024) pour 7 845 bâtiments sur 18 526, **estimé** pour les autres (`est: 1` dans les tuiles) |
| Largeur des chaussées | Mesurée entre les îlots officiels, moins les trottoirs du recensement, pour 783 tronçons sur 938, sinon **estimée** |
| Contour des bâtiments absents des sources | **Inventé** pour 2 083 bâtiments (`syn: 1`), sur des parcelles réelles |
| Lampadaires | Position **inventée** ; lumière blanche, comme les LED de la Ville |
| Modèles de véhicules | **Inventés**, sans marque ; cotes et masses plausibles |
| Autres véhicules et passants | **Inventés** ; ils suivent les vrais sens uniques et les feux cartographiés, dont les durées sont inventées |
| Textures, dessin des façades, vitrines, balcons | **Inventés** (générés par le jeu, pas de photos) |
| Températures | Normales de janvier de l'Observatorio Central (1991-2020) : 20,2 °C au plus bas, 30,1 °C au plus haut ; l'effet de chaque temps est **inventé** |
| Météo | Types de temps et origine des vents réels ; durée, force et fréquence **inventées** (il pleut bien plus souvent que dans la réalité) |
| Relief (sol plat), tranchée du Sarmiento (voies au niveau du sol) | **Simplifiés** |

## Organisation

```
tools/fetch_overture.py   télécharge les données brutes d'une zone
tools/fetch_city.py       télécharge les données ouvertes de la Ville
tools/extract_buses.py    tire des horaires officiels les lignes qui traversent la zone
tools/build_map.py        en fait des tuiles de 250 m dans public/map/
tools/areas.json          zones : nom, emprise, point de départ
src/map/                  format des tuiles, projection, réseau de rues
src/world/                chargement des tuiles, maillages, collisions, ciel, matières, lumières, arbres, météo, image finale
src/vehicles/             caractéristiques, physique, modèles, dégâts, livrées, lignes de bus, circulation
src/player/ src/ui/       joueur et passants, mini-carte et plan
```

Aucune image n'est téléchargée : les textures (2048 × 2048) sont calculées par la carte graphique au démarrage (`src/world/forge.ts`). Tout l'éclairage public est peint dans une seule texture vue de dessus (`src/world/lamps.ts`), que chaque matière lit. Une seconde vue de dessus (`src/world/streetMap.ts`) donne au sol la place des trottoirs et la hauteur des maisons, pour placer les flaques et leurs reflets.

Seules les tuiles proches du joueur sont chargées : agrandir la zone n'alourdit pas le rendu.

### Régénérer ou étendre la carte

```sh
python3 -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
.venv/bin/python tools/fetch_overture.py --area almagro --out data/raw/almagro
.venv/bin/python tools/fetch_city.py --out data/raw/ciudad
.venv/bin/python tools/extract_buses.py --gtfs data/raw/ciudad/gtfs.zip --area almagro --out data/raw/ciudad/buses.json
.venv/bin/python tools/build_map.py --area almagro --raw data/raw/almagro --city data/raw/ciudad --out public/map/almagro
```

Pour un autre quartier, ajouter une entrée dans `tools/areas.json`, générer ses tuiles, puis changer le dossier chargé dans `src/main.ts`.

## Licences des données

© les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), [Overture Maps Foundation](https://docs.overturemaps.org/attribution/), Google Open Buildings (CC BY 4.0), Microsoft Building Footprints (ODbL), [Buenos Aires Data](https://data.buenosaires.gob.ar) (Gobierno de la Ciudad de Buenos Aires). Les tuiles de `public/map/` en dérivent et restent sous ODbL.
