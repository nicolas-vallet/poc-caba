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
| F | monter, descendre |
| M | plan du quartier (un clic y téléporte) |
| T | avancer l'heure de 2 h |
| G | qualité d'image : basse, moyenne, haute |

Véhicules : voiture, taxi porteño, vélo, moto, camion, colectivo. Un de chaque attend au point de départ, devant le café Las Violetas (Rivadavia et Medrano). Les véhicules garés ou en circulation se conduisent aussi.

La qualité d'image commence à « haute » et baisse d'elle-même si la machine ne suit pas, tant qu'on n'a pas choisi avec G.

## Ce qui est réel, ce qui ne l'est pas

| Élément | Origine |
| --- | --- |
| Tracé, nom, classe et sens des rues, voies ferrées, parcs | OpenStreetMap, via Overture Maps |
| Passages piétons, feux, arrêts de bus, stations Ecobici, bouches de subte | OpenStreetMap (position ramenée au trottoir le plus proche) |
| Emprise au sol des bâtiments | Google Open Buildings, OpenStreetMap, Microsoft ; 1 578 contours vus du ciel débordaient sur la rue et ont été **rognés** |
| Enseignes des commerces | Overture Places, placées sur la façade la plus proche |
| Arbres : position, espèce, hauteur | Recensement de l'arbolado de la Ville (rues 2017-2018, parcs), environ 12 000 |
| Nombre d'étages | Relevé d'usage du sol de la Ville (2022-2024) pour 7 845 bâtiments sur 18 526, **estimé** pour les autres (`est: 1` dans les tuiles) |
| Largeur des chaussées | Mesurée entre les îlots officiels, moins les trottoirs du recensement, pour 783 tronçons sur 938, sinon **estimée** |
| Contour des bâtiments absents des sources | **Inventé** pour 2 083 bâtiments (`syn: 1`), sur des parcelles réelles |
| Lampadaires | Position **inventée** ; lumière blanche, comme les LED de la Ville |
| Circulation et passants | **Inventés** ; ils suivent les vrais sens uniques et les feux cartographiés, dont les durées sont inventées |
| Textures, dessin des façades, vitrines, balcons | **Inventés** (générés par le jeu, pas de photos) |
| Relief (sol plat), tranchée du Sarmiento (voies au niveau du sol) | **Simplifiés** |

## Organisation

```
tools/fetch_overture.py   télécharge les données brutes d'une zone
tools/fetch_city.py       télécharge les données ouvertes de la Ville
tools/build_map.py        en fait des tuiles de 250 m dans public/map/
tools/areas.json          zones : nom, emprise, point de départ
src/map/                  format des tuiles, projection, réseau de rues
src/world/                chargement des tuiles, maillages, collisions, ciel, matières, lumières, arbres, image finale
src/vehicles/             caractéristiques, physique, modèles, stationnement, circulation
src/player/ src/ui/       joueur et passants, mini-carte et plan
```

Aucune image n'est téléchargée : les textures (2048 × 2048) sont calculées par la carte graphique au démarrage (`src/world/forge.ts`). Tout l'éclairage public est peint dans une seule texture vue de dessus (`src/world/lamps.ts`), que chaque matière lit.

Seules les tuiles proches du joueur sont chargées : agrandir la zone n'alourdit pas le rendu.

### Régénérer ou étendre la carte

```sh
python3 -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
.venv/bin/python tools/fetch_overture.py --area almagro --out data/raw/almagro
.venv/bin/python tools/fetch_city.py --out data/raw/ciudad
.venv/bin/python tools/build_map.py --area almagro --raw data/raw/almagro --city data/raw/ciudad --out public/map/almagro
```

Pour un autre quartier, ajouter une entrée dans `tools/areas.json`, générer ses tuiles, puis changer le dossier chargé dans `src/main.ts`.

## Licences des données

© les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), [Overture Maps Foundation](https://docs.overturemaps.org/attribution/), Google Open Buildings (CC BY 4.0), Microsoft Building Footprints (ODbL), [Buenos Aires Data](https://data.buenosaires.gob.ar) (Gobierno de la Ciudad de Buenos Aires). Les tuiles de `public/map/` en dérivent et restent sous ODbL.
