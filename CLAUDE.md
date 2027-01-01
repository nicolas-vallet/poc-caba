# GTA CABA

Jeu 3D dans le navigateur (Vite, TypeScript, Three.js) dans les rues réelles de Buenos Aires. Premier quartier : Almagro.

- `npm run dev`, `npm test`, `npm run typecheck`, `npm run build`
- Repère : mètres, x vers l'est, z vers le SUD, y vers le haut. Un angle vaut `atan2(dz, dx)` ; tous les modèles regardent vers +x.
- `public/map/` est généré par `tools/` : ne jamais l'éditer à la main, relancer `tools/build_map.py` (voir README).
- Fidélité : une donnée estimée ou inventée est toujours marquée dans les tuiles (`est`, `syn`). Ne pas la présenter comme réelle.
- Code et commentaires en anglais, textes du jeu et documentation en français.
