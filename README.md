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
| E | parler à quelqu'un qui a du travail, continuer un dialogue ; prendre un objet, et le garder enfoncé pour s'en servir ; au volant devant un garage, faire réparer ; à pied devant une banque, ouvrir le guichet ; en service, prendre la lance, soigner, arrêter un suspect |
| Clic gauche, ou E enfoncé | lance en main : arroser |
| N | au volant devant un garage : choisir une peinture (1 à 8) |
| P | partie : journal des missions, sauvegarde, test de fluidité |
| M | plan du quartier (un clic sur un endroit, puis 1 pour l'itinéraire GPS ou 2 pour s'y téléporter ; en taxi avec chauffeur, le clic change la destination) |
| H | au volant : klaxon, tant que la touche est enfoncée ; les véhicules devant se pressent |
| L | au volant : allumer ou éteindre les phares (ils s'allument seuls la nuit et sous la pluie) |
| B | au volant d'une ambulance, d'un camion de pompiers ou d'une voiture de patrouille : gyrophare et sirène |
| J | au volant d'un de ces véhicules : prendre ou finir son service de pompier, d'ambulancier ou de policier (confirmation demandée pendant une intervention) |
| R | au volant d'un taxi : libre ou hors service (confirmation demandée si un client est à bord) |
| V | passer de la vue à la troisième personne à la première, à pied comme au volant, et retour |
| T | avancer l'heure de 2 h |
| C | changer le temps qu'il fait |
| G | qualité d'image : basse, moyenne, haute |

Véhicules : voiture, taxi porteño, vélo, moto, camion, colectivo, ambulance, et le camion des bomberos quand il y a un incendie. Un de chaque attend au point de départ, devant le café Las Violetas (Rivadavia et Medrano). Les véhicules garés ou en circulation se conduisent aussi.

Rien ne se traverse : murs, arbres, mobilier, véhicules et passants résistent, et un choc violent cabosse la carrosserie, tord la direction, use le moteur et blesse. Un véhicule sous 15 % ne roule plus que difficilement, à 0 % son moteur est mort.

Les véhicules sont **bien plus vifs que dans la réalité**, pour le plaisir de conduire : une voiture passe de 0 à 50 km/h en 2,2 s et s'arrête depuis 50 km/h en 7,4 m. Les réglages sont dans `src/vehicles/specs.ts` et en tête de `src/vehicles/physics.ts`. La nuit, les surfaces renvoient moins de lumière que le jour, pour que les phares n'éblouissent pas.

Ils sont aussi **trois fois plus résistants** qu'un réglage réaliste (`TOUGH` dans `src/vehicles/damage.ts`) : état du moteur et direction faussée. Les bosses, elles, restent aussi visibles.

**GPS** : l'itinéraire choisi sur le plan s'affiche en violet sur le plan et la mini-carte. Au volant il suit les sens de circulation, à pied il prend le plus court. Il reste affiché pendant une course ou une mission, à côté de leur propre trajet ; la téléportation, elle, est alors fermée.

**Abandon** : quitter le service ou le taxi avec un client à bord, ou abandonner une mission depuis le menu, demande toujours une confirmation.

Au klaxon, ceux qui précèdent accélèrent jusqu'à la limite (60 km/h en avenue, 40 en rue), se serrent et contournent ce qui bloque leur file s'il y a une autre voie. Ils ne grillent pas les feux et n'entrent pas dans un carrefour dont la sortie est pleine. Les autres conducteurs klaxonnent aussi, mais seulement derrière un véhicule arrêté sans raison, à deux au plus, et pas dans une file qui attend un feu. Les sons sont **calculés** par le jeu, sans enregistrement.

Attendre à un arrêt fait venir un colectivo d'une des lignes qui le desservent. On y voyage assis, côté fenêtre ; la souris tourne la tête.

Le temps change tout seul, toutes les deux à quatre minutes : beau temps, nuages, pluie, orage, puis pampero (vent froid du sud-ouest après l'orage) ou sudestada (vent du sud-est et longue pluie). La pluie mouille les rues, forme des flaques (surtout dans les caniveaux, le long des trottoirs) et réduit l'adhérence ; le vent penche les arbres et déporte surtout les deux-roues. Les éclairs sont supprimés si le système demande de réduire les animations.

## Vue à la première personne

V change de vue à pied, au volant, et comme client d'un taxi ou d'un colectivo. À pied, on voit son corps en baissant les yeux ; les touches de côté font alors marcher de côté. Au volant, la souris tourne la tête, la molette rapproche le regard, et les yeux reviennent vers la route quand on roule.

Chaque véhicule a son habitacle (`src/interior/`), construit aux cotes de sa carrosserie : tableau de bord, aiguilles qui suivent la vitesse et le régime, écran avec le vrai plan des rues, radio, sièges, ceintures, portières, mains du joueur sur le volant ou le guidon. Les rétroviseurs montrent ce qui se passe derrière. La pluie ruisselle sur les vitres et les essuie-glaces la chassent ; un pare-brise abîmé se fend. Les matières (cuir, tissu, moquette, métal brossé, bois) sont calculées par le jeu. Une voiture sur deux environ roule avec un ou plusieurs passagers.

Sous le rétroviseur des voitures et des taxis, ou en haut du pare-brise des camions et des colectivos, pend l'un des 22 objets de `src/interior/charms.ts`, ou rien dans un quart des véhicules environ (choix et proportion **inventés**, toujours les mêmes pour un même véhicule). C'est un vrai pendule (`src/interior/sway.ts`) : il part vers l'extérieur des virages, vers l'avant au freinage, vrille et bute contre le pare-brise. Les gouttes de pluie subissent les mêmes forces, plus leur poids et le vent de la vitesse, sur chaque vitre.

Le détail n'existe que pour le véhicule où l'on est : environ 240 000 triangles, retirés en sortant. Les rétroviseurs se contentent d'une rue simplifiée (arbres et véhicules sommaires, seulement les passants de derrière), redessinée une image sur trois en qualité haute, une sur quatre sinon, et jamais quand on ne les regarde pas.

## Garages et banques

Les garages (clé orange) et les banques (`$` vert) sont sur le plan, sur la mini-carte et dans la rue, sous un rond de même couleur.

- **Garage** : s'arrêter près du cercle orange, puis E. En deux secondes et demie, le véhicule redevient neuf : carrosserie, vitres, lampes, direction, moteur. Le prix suit les dégâts, jusqu'à 60.000 pesos pour une voiture, 35.000 pour une moto, 125.000 pour un colectivo. Il se paie en liquide, puis sur le compte en banque. Un véhicule en feu n'est pas accepté, et un moteur mort n'amène plus personne au garage.
- **Peinture** : au même endroit, N ouvre le nuancier de huit couleurs. Tous les véhicules se repeignent, **sauf les taxis et les colectivos** ; une ambulance ou un camion de pompiers y perd ses inscriptions. Il en coûte 18.000 pesos pour une voiture, 9.000 pour une moto, 3.000 pour un vélo, 35.000 pour un camion. Les bosses restent, et une tôle brûlée se répare d'abord. Si la police vous cherche, l'alerte baisse aussitôt d'un niveau (une seule fois, jusqu'au prochain signalement) et elle ne reconnaît plus le véhicule : le reste s'oublie deux fois et demie plus vite. Prix et effet **inventés**.
- **Banque** : à pied devant la porte, E ouvre le guichet : tout déposer, retirer 50.000 pesos, tout retirer. Après un accident mortel, **l'argent en poche est perdu, celui de la banque reste**.

## Hôpitaux et ambulances

Dix hôpitaux et cliniques sont sur le plan et la mini-carte (un H ; bord vert pour ceux qui ont une guardia) : Hospital Italiano, Sanatorio Güemes, Sanatorio Franchin, Hospital Naval, Hospital de Odontología Dueñas, Policlínico UOM, Clínica de la Ciudad, Sanatorio Dupuytren, Clínica San Jerónimo, Hospital de Asma y Alergia. Ramos Mejía et Durand, juste au-delà de la zone jouable, attendent un agrandissement. Après un accident mortel, on se réveille devant la guardia la plus proche.

Les ambulances attendent devant l'Italiano et le Güemes, partent sur un appel, s'y arrêtent, puis reviennent. Trois circulent autour d'une guardia, une seule ailleurs. Gyrophare allumé, elles vont plus vite, passent les feux rouges quand le carrefour est libre, et les autres leur cèdent le passage. Elles se conduisent. `src/vehicles/ambulances.ts` offre `send` (envoyer à un endroit), `bring` (ramener à un hôpital) et `closest` (hôpital le plus proche).

## Feu et pompiers

Chaque chose qui brûle a une réserve d'énergie, une puissance maximale, une vitesse de montée et un seuil d'inflammation (`src/fire/`). La chaleur rayonnée décroît avec la distance, le vent couche les flammes et attise, la pluie freine, le toit et les vitres d'un véhicule protègent d'abord l'intérieur.

- **Allumage** : un choc violent sur un moteur déjà abîmé, un réservoir percé près d'une étincelle, un poteau électrique arraché, un moteur à bout de souffle que l'on force, ou de temps en temps un conteneur à déchets (fréquence **inventée**). Un petit choc sur une voiture saine ne l'allume jamais.
- **Propagation** : aux véhicules, arbres, conteneurs, sacs, terrasses, abribus et commerces assez proches, et le long d'une traînée d'essence. À 50 cm, la voiture voisine s'enflamme au bout de 9 minutes de feu dans la simulation, contre 8 environ dans l'essai de référence ; de l'autre côté de la rue, jamais.
- **Dégâts** : peinture grillée, pneus et vitres qui éclatent, carcasse affaissée, conteneurs fondus, arbres nus, chaussée et façades noircies. Les murs des immeubles ne s'effondrent pas.
- **Fin** : le feu meurt quand il n'a plus de combustible. Une voiture seule brûle 44 minutes, soit moins de 4 minutes de jeu ; entourée de choses inflammables, elle les allume et l'incendie dure.
- **Pompiers** : un passant appelle, l'engin part de la vraie caserne la plus proche, deux lances de 475 L/min refroidissent le foyer. Arrêter l'eau trop tôt laisse repartir le feu. Un grand incendie fait venir un second engin.
- **Gens** : les conducteurs s'arrêtent et sortent, les passants fuient ou regardent de loin, la circulation évite la rue. Le joueur se brûle s'il approche trop.

Le feu va **12 fois plus vite** que dans la réalité (`PACE` dans `fuels.ts`), comme les journées du jeu. Sources : puissance moyenne de 4,15 MW au plus fort sur 148 essais de voitures ([Fire Technology, 2025](https://link.springer.com/article/10.1007/s10694-025-01701-5)) ; seuils d'inflammation et distance entre voitures, rapport BRANZ SR 255.

## Blessés, témoins et alerte

Un piéton heurté à plus de 18 km/h reste à terre. La part de ceux qui meurent suit une étude américaine (Tefft, AAA Foundation, 2011) : environ 10 % à 37 km/h, 50 % à 68, 75 % à 80. Une demi-minute à deux minutes plus tard selon les rues, une ambulance de la guardia la plus proche s'arrête, deux secouristes soignent le blessé et l'emportent sur un brancard. Les blessés graves meurent si personne n'arrive à temps. Les gens qui donnent du travail se relèvent toujours. La tenue des secouristes est **inventée**.

Un délit ne compte que si un passant le voit : mettre le feu, renverser quelqu'un, prendre un véhicule à ses occupants. Le conducteur et tous les passagers sont alors jetés dehors, par la porte la plus proche, et chacun téléphone s'il en a le temps : voler un véhicule occupé se sait donc même dans une rue vide, en taxi comme en colectivo. Un passant voit à 42 m le jour et 24 m la nuit, jamais à travers un mur, et pas dans son dos quand l'acte est silencieux. Il téléphone pendant 7 secondes, sous une icône rouge ; s'il tombe avant la fin, la police ne sait rien. L'alerte a trois niveaux : calme, signalé, recherché. Elle baisse d'un niveau en 40 secondes à plus de 140 m, en 16 secondes dans une voiture que personne n'a vue. **Aucun policier ne poursuit encore le joueur** : l'alerte ne joue que sur les missions. Distances et durées **inventées**. Entre 21 h et 7 h, il y a moins de monde dehors, estimation aussi.

## Chauffeur de taxi

Au volant d'un taxi, des passants au bord du trottoir lèvent le bras (flèche jaune, point jaune sur la mini-carte). S'arrêter près de l'un d'eux le fait monter ; il donne un carrefour ou un lieu réel du quartier, et le chemin qui respecte les sens uniques se dessine sur les cartes. S'arrêter dans le cercle jaune fait payer la course. Les chocs et les longs détours usent la patience du client : à bout, il descend sans payer. L'argent gagné est gardé dans le navigateur.

Le taximètre applique le tarif officiel (décret 373/26 de la Ville), dans `src/taxi/fare.ts` :

| | Jour (6 h à 22 h) | Nuit (22 h à 6 h) |
| --- | --- | --- |
| Depuis le 1/11/2026 | ficha $ 255, prise en charge $ 2.550 | ficha $ 306, prise en charge $ 3.060 |
| À partir du 1/2/2027 | ficha $ 310, prise en charge $ 3.100 | ficha $ 372, prise en charge $ 3.720 |

La prise en charge (bajada de bandera) vaut 10 fichas, puis une ficha s'ajoute tous les 200 m ou par minute d'attente. Le barème se choisit d'après la date réelle, le jour ou la nuit d'après l'heure du jeu. Montants relevés dans la presse ([NotiTaxi](https://notitaxi.com/tarifa-del-taxi-en-caba-2026/), [iProfesional](https://www.iprofesional.com/negocios/464236-ciudad-prepara-fuerte-suba-en-taxis-de-cuanto-sera-bajada-de-bandera-y-ficha)) ; le [décret](https://boletinoficial.buenosaires.gob.ar/normativaba/norma/885043) confirme les dates, ses annexes chiffrées n'ont pas été lues. **Suppositions** : l'attente se compte sous 12 km/h, et chaque ficha suit l'heure à laquelle elle tombe. Le supplément pour bagages n'existe pas dans le jeu.

La qualité d'image commence à « haute » et baisse d'elle-même si la machine ne suit pas, tant qu'on n'a pas choisi avec G.

## Pompier, ambulancier, policier

On prend son service avec E devant l'un des postes marqués sur le plan, ou avec J au volant du véhicule. Un véhicule attend devant chaque poste. Une fois au volant, les appels arrivent l'un après l'autre, avec un délai pour s'y rendre et l'itinéraire sur les cartes. La paie tombe à la fin de chaque intervention, et rien n'est payé si elle échoue.

- **Pompier** (écusson B) : un véhicule, un conteneur ou un commerce brûle pour de vrai, avec les règles de la partie Feu. S'arrêter à distance, prendre la lance à l'arrière du camion (58 m de tuyau), viser les flammes et arroser encore un peu après qu'elles ont disparu. Plus on sauve, plus on gagne. Les autres bomberos ne viennent que si cela dure.
- **Ambulancier** (H à bord vert) : piéton renversé, accident de la route, malaise dans la rue ou dans un immeuble. Soigner avec E enfoncé, mener le brancard à l'arrière de l'ambulance, puis conduire le patient à la guardia la plus proche. Son état baisse avec le temps et à chaque choc. Un vrai blessé de la rue proche passe avant les appels, sauf si c'est le joueur qui l'a renversé. L'intérieur de l'immeuble n'est pas montré.
- **Policier** (écusson P) : un suspect à pied s'enfuit dès qu'il voit la police, d'abord plus vite, puis essoufflé ; courir et l'arrêter avec E. Un suspect en voiture volée grille les feux ; le percuter ou le bloquer lui fait perdre son sang-froid, et il finit à pied. Le menotté suit jusqu'à la voiture, puis on le conduit à la comisaría. Le renverser réduit la prime.

Pendant une intervention, ni téléportation ni mission. Le code est dans `src/duty/`.

## Missions

Les gens qui ont du travail sont des ronds rouges à lettre sur les cartes. On leur parle avec E, on accepte ou on refuse. Ils parlent l'espagnol de Buenos Aires, sous-titré en français. Pendant une mission, le plan ne téléporte plus, l'heure et le temps ne se changent plus à la main, et aucun incendie ne se déclare au hasard. Après un échec, on recommence au dernier point de reprise.

**La entrega** : Beto, rue Yapeyú, confie un camion à livrer à Mirta derrière l'Abasto, en moins de 6 minutes. Chaque choc abîme la marchandise et réduit la paie, de 180.000 à 72.000 pesos. Refaire la mission rapporte moitié moins. Les lieux sont réels ; les personnages, l'histoire, la paie et la durée sont **inventés**.

**La cola** : Tito, rue Potosí, derrière l'Hospital Italiano, prête un taxi pour suivre le pick-up bordeaux de Quique jusqu'à Boedo et Independencia, environ 5 à 7 minutes. À moins de 20 m, sa méfiance monte, moins vite dans une file à l'arrêt ou derrière une autre voiture ; un choc la fait bondir. Au-delà de 130 m pendant 15 secondes, il est perdu. Il grille les feux quand la voie est libre. À l'arrivée, on s'arrête entre 20 et 60 m et on observe. Paie : 150.000 pesos. Personnages, histoire, paie et trajet **inventés**, lieux réels.

**La quema** : après « La cola », Beto appelle. Il faut prendre un bidon à côté de lui, aller rue Rocamora, verser l'essence sur le pick-up de Quique en gardant E enfoncé 4 secondes, puis s'éloigner de 240 m sans être vu des bomberos, qui arrivent environ 80 secondes après le feu. Si la police a été prévenue, il faut aussi attendre qu'elle oublie. La mission se passe la nuit, l'horloge avance à 22 h s'il le faut. Paie : 220.000 pesos, moins 15 % si un témoin a appelé, moins 30 % si Lautaro est recherché, et la moitié si quelqu'un est mort ; ces réductions valent pour toutes les missions. Personnages, histoire et paie **inventés**, lieux réels.

Les missions s'ouvrent l'une après l'autre : le contact téléphone quand la suivante est prête, et chaque contact propose toujours la plus avancée de ses missions. Le journal, touche P, rappelle ce qui a été appris.

Une mission est un fichier de `src/missions/files/` : des lieux désignés par une rue, un coin et une distance, des personnages, des véhicules et des étapes (`board` monter, `drive` conduire, `tail` suivre sans se faire voir, `talk` parler, `phone` téléphoner, `take` prendre le bidon, `burn` mettre le feu, `flee` s'éloigner). Le format est décrit dans `src/missions/script.ts`. `npm test` vérifie que chaque nom existe, que chaque lieu est sur la carte et qu'un camion peut s'y rendre. Une nouvelle mission s'ajoute à la liste dans `src/main.ts`.

L'argent en poche, commun au taxi et aux missions, le compte en banque et les missions réussies sont gardés dans le navigateur. La touche P permet de les copier, de les télécharger et de les reprendre ailleurs.

**Test de fluidité** (touche P) : même lieu, même heure et même temps, dans les trois qualités, pendant 40 secondes environ. Le résultat est un texte à copier. « Un poursuivant » est le coût de la physique d'un véhicule de plus, sans la réflexion de son conducteur, qui n'existe pas encore.

## Décor et vie de la rue

Le petit mobilier est dessiné par carrés de 50 m, autour du joueur seulement ; ce qui bouge (balançoires, linge, drapeaux, enseignes, calesita, fontaine) est animé par la carte graphique, sans travail pour le processeur. Les pigeons s'envolent quand on approche, au klaxon et au bruit d'un choc. Les chiens suivent leur maître et s'écartent des véhicules. Les feuilles volent avec le vent et derrière les voitures, et collent au sol sous la pluie. Pour ajouter un objet : son dessin dans `src/world/extras.ts`, son poids et sa résistance dans `stuff.ts`, sa place dans `tools/decor.py`.

L'image est calculée à la résolution de la qualité choisie, puis agrandie à celle de l'écran avec un léger renforcement des contours (`src/world/picture.ts`).

## Ce qui est réel, ce qui ne l'est pas

| Élément | Origine |
| --- | --- |
| Tracé, nom, classe et sens des rues, voies ferrées, parcs | OpenStreetMap, via Overture Maps |
| Bouches et ascenseurs de subte, vados, paradas de taxi, points et conteneurs verts, panneaux d'affichage, statues et fontaines | Jeux de données de la Ville ; position ramenée au trottoir ou à la pelouse la plus proche. Les codes CPM et PPL du mobilier urbain sont **lus** comme panneau d'affichage et écran lumineux. L'allure des œuvres d'art est **inventée** |
| Pistes cyclables protégées | Réseau de la Ville, 20,4 km, dont 5,3 km sur les avenues (Corrientes, Córdoba, Estado de Israel, Ángel Gallardo) : à sens unique, sur toute la file de gauche, [comme la Ville les décrit](https://www.buenosaires.gob.ar/noticias/finalizaron-las-obras-de-las-ciclovias-en-corrientes-y-cordoba). Dans les rues, elles sont placées à gauche du sens de circulation (**supposé**). Dessin des séparateurs et des marquages : typique, pas relevé sur place |
| Cyclistes | **Inventés** : nombre, allure, vélos et trajets. Ils ne roulent que sur les pistes ci-dessus : dans les deux sens dans les rues, dans le sens de la circulation sur les avenues, selon les données de la Ville. Dans une rue, ils font demi-tour là où la piste s'arrête, et sont moins nombreux la nuit et sous la pluie (**supposé**) |
| Grilles des places, terrains de jeu et de sport | OpenStreetMap pour l'emplacement ; jeux, bancs et lignes **inventés** |
| Hôpitaux : nom, adresse, bâtiment | OpenStreetMap, Overture et la Ville. Guardia attestée pour l'Italiano (Gascón 450) et le Güemes (Acuña de Figueroa 1240), **supposée** pour le Franchin et le Naval. Le Güemes prend les 21 étages relevés à ses portes, sur toute son emprise (**approximatif**) ; son héliport est réel |
| Garages et banques : nom, adresse, métier | Overture Maps (confiance d'au moins 0,6), gardés seulement si la rue de leur adresse passe devant. Certains ont pu fermer ou changer de nom. La porte exacte est **estimée** ; prix, durée des réparations et ouverture jour et nuit sont **inventés** |
| Portes, enseignes des hôpitaux, places d'ambulances | **Inventées**, près de l'adresse réelle |
| Casernes des bomberos : nom, adresse, position | Jeu de données de la Ville (7 casernes autour d'Almagro). L'engin part de la plus proche ; son temps de trajet est **raccourci** |
| Feu : puissance, durée, seuils d'inflammation | Ordres de grandeur d'essais publiés pour les voitures ; **estimés** pour les autres véhicules, les arbres, le mobilier et les commerces (`src/fire/fuels.ts`) |
| Camion et équipement des bomberos, nombre de sapeurs, composition du mobilier qui brûle | **Inventés** ; gyrophares rouges, comme le veut la loi 24.449 (art. 32) |
| Comisaría Vecinal 5-A : nom, adresse, position | Jeu de données de la Ville |
| Postes de service | Rue la plus proche du vrai bâtiment. Aucune caserne n'est dans la zone jouable : celui des pompiers est au bord de la zone, au plus près du Destacamento Miserere (**approximatif**) |
| Voiture de patrouille et tenue du policier | **Inventées** ; gyrophare bleu, comme le veut la loi 24.449 (art. 32). Couleurs approchées, disposition supposée |
| Appels, victimes, suspects, délais et paies des trois métiers, débit de la lance du joueur (quatre fois une lance réelle) | **Inventés** |
| Ambulances | Gabarit d'une Mercedes-Benz Sprinter, modèle que la Ville emploie ; gyrophares verts, comme le veut la loi 24.449 (art. 32). Livrées et trajets **inventés** |
| Calesita de la Plaza Almagro | Overture Places pour l'emplacement ; manège et chevaux d'un modèle courant, **inventés** |
| Bennes à gravats, échafaudages, chantiers, boîtes aux lettres, panneaux, chariots, sacs, tables d'échecs, niches, guirlandes, enseignes au néon, étalages des commerces | **Inventés** (6e valeur à 1 dans la liste `d` des tuiles) ; les étalages suivent le type réel du commerce |
| Drapeaux, pancartes d'agences, toits aménagés, plaques d'égout, feuilles mortes | **Inventés** par le jeu, sans donnée dans les tuiles (`src/world/decor.ts`) |
| Pigeons, chiens et leurs promeneurs, feuilles et papiers au vent | **Inventés** (`src/world/life.ts`) |
| Terrasses, potelets, arceaux, poteaux et câbles, poubelles, fresques, affiches, pots de fleurs, linge | **Inventés** (6e valeur à 1 dans la liste `d` des tuiles) |
| Passages piétons, feux, stations Ecobici | OpenStreetMap (position ramenée au trottoir le plus proche) |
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
| Masse et résistance du mobilier, des arbres et des clôtures | Ordres de grandeur **estimés** par type d'objet (`src/world/stuff.ts`), pas des mesures faites à Almagro |
| Habitacles, tableaux de bord, tenue et nombre des occupants | **Inventés**, sans marque ni modèle réel ; seul le plan des rues sur l'écran est réel |
| Autres véhicules et passants | **Inventés** ; ils suivent les vrais sens uniques et les feux cartographiés, dont les durées sont inventées. Nombre de files : **estimé** d'après la largeur. Le Metrobús de l'avenida La Plata est réservé aux colectivos |
| Clients de taxi | **Inventés** ; destinations réelles (carrefours, stations de subte, grands lieux du quartier), tarif officiel |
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
tools/decor.py            place le décor des rues et des places
tools/hospitals.py        hôpitaux : bâtiments, portes, places d'ambulances
tools/fire_stations.py    casernes de pompiers autour de la zone
tools/police_stations.py  comisarías de la zone
tools/services.py         garages et banques de la zone
tools/areas.json          zones : nom, emprise, point de départ
src/map/                  format des tuiles, projection, réseau de rues
src/world/                chargement des tuiles, maillages, collisions, ciel, matières, lumières, arbres, météo, image finale
src/vehicles/             caractéristiques, physique, modèles, dégâts, livrées, lignes de bus, circulation
src/fire/                 combustibles, propagation, flammes et fumée, suie, sons, pompiers
src/missions/             format, moteur et fichiers des missions
src/law/                  délits, témoins, alerte
src/duty/                 pompier, ambulancier, policier : postes, appels, interventions
src/taxi/                 tarif officiel, courses, taximètre à l'écran
src/player/ src/ui/       joueur, passants et secouristes, mini-carte et plan
```

La circulation (`src/vehicles/traffic.ts`) est faite de conducteurs qui regardent devant eux :

- chacun suit celui qui le précède à une distance qui dépend de sa vitesse, et freine pour qui va couper sa route ;
- les files se prolongent d'une rue à l'autre (`src/vehicles/lanes.ts`) : on se place avant de tourner, et là où il y a moins de files, on se rabat à tour de rôle ;
- un carrefour se réserve. Personne n'y entre sans la place d'en sortir ni en travers du chemin d'un autre, et qui tourne laisse passer les piétons ;
- un véhicule arrêté se contourne s'il y a la place, sinon le conducteur recule un peu et recommence.

Les passants (`src/player/people.ts`) vont de coin de rue en coin de rue (`src/player/pavements.ts`), traversent aux passages, au vert ou quand personne n'arrive, contournent ce qui les gêne et changent de chemin s'ils n'avancent plus. `tests/flow.test.ts` fait vivre la vraie ville pendant près de deux minutes et échoue si un bouchon se forme.

Le mobilier percuté suit une vraie mécanique (`src/world/rigid.ts` pour les solides, `src/world/props.ts` pour les chocs). Ce qui est posé glisse, bascule et se vide. Ce qui est fixé tient tant que l'énergie du choc reste sous la résistance de sa fixation, puis s'arrache en absorbant cette énergie. Le véhicule et les passants reçoivent exactement l'impulsion inverse : c'est elle qui fait les dégâts. Seuls les bâtiments, les bouches de subte, leurs ascenseurs, la fontaine, le monument, le grand mât et le point vert ne bougent jamais. Une tuile quittée puis rechargée retrouve son état d'origine.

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
