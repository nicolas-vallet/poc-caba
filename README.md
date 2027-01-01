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

Véhicules : voiture, taxi porteño, vélo, moto, camion, colectivo. Un de chaque attend au point de départ, devant le café Las Violetas (Rivadavia et Medrano). Les véhicules garés dans les rues se conduisent aussi.

## Ce qui est réel, ce qui ne l'est pas

| Élément | Origine |
| --- | --- |
| Tracé, nom, classe et sens des rues, voies ferrées, parcs | OpenStreetMap, via Overture Maps |
| Passages piétons, feux, arrêts de bus, stations Ecobici, bouches de subte | OpenStreetMap (position ramenée au trottoir le plus proche) |
| Emprise au sol des bâtiments | Google Open Buildings, OpenStreetMap, Microsoft |
| Enseignes des commerces | Overture Places, placées sur la façade la plus proche |
| Largeur des chaussées | **Estimée** d'après la distance mesurée entre façades opposées, sinon valeur par type de rue |
| Hauteur des bâtiments | **Estimée** sauf pour 167 bâtiments (`est: 1` dans les tuiles) |
| Bâtiments des îlots vides dans les sources | **Inventés**, environ 1 500 sur 17 000 (`syn: 1`) |
| Arbres | **Inventés** pour la plupart, seuls quelques-uns sont cartographiés |
| Dessin des façades, relief (sol plat), tranchée du Sarmiento (voies au niveau du sol) | **Simplifiés** |

La Ville publie des données ouvertes plus précises, dont les hauteurs (« Tejido urbano ») et l'arbolado : <https://data.buenosaires.gob.ar>. C'est la prochaine amélioration logique de la fidélité.

## Organisation

```
tools/fetch_overture.py   télécharge les données brutes d'une zone
tools/build_map.py        en fait des tuiles de 250 m dans public/map/
tools/areas.json          zones : nom, emprise, point de départ
src/map/                  format des tuiles, projection, réseau de rues
src/world/                chargement des tuiles, maillages, collisions, ciel
src/vehicles/             caractéristiques, physique, modèles, stationnement
src/player/ src/ui/       piéton, mini-carte et plan
```

Seules les tuiles proches du joueur sont chargées : agrandir la zone n'alourdit pas le rendu.

### Régénérer ou étendre la carte

```sh
python3 -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
.venv/bin/python tools/fetch_overture.py --area almagro --out data/raw/almagro
.venv/bin/python tools/build_map.py --area almagro --raw data/raw/almagro --out public/map/almagro
```

Pour un autre quartier, ajouter une entrée dans `tools/areas.json`, générer ses tuiles, puis changer le dossier chargé dans `src/main.ts`.

## Licences des données

© les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), [Overture Maps Foundation](https://docs.overturemaps.org/attribution/), Google Open Buildings (CC BY 4.0), Microsoft Building Footprints (ODbL). Les tuiles de `public/map/` en dérivent et restent sous ODbL.
