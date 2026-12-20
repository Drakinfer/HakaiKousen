# Ticket 58 · Mises à jour successives de Pokémon

- Branche `agent/trello-batch-20261220-174939-d67945`.
- Sur la fiche d’administration `src/app/admin/pokemons/[id]/page.js`, chaque identifiant de route a son propre état. Les données initiales du formulaire gardent la même référence pendant le chargement des options. L’identifiant de la fiche figure dans l’URL et dans les données envoyées par le formulaire.
- Les assertions locales réussissent pour trois enregistrements simulés sur deux fiches, dans l’ordre 25, 26, 25. Elles vérifient également la stabilité des données initiales lors d’un nouveau rendu. ESLint ciblé relève 0 erreur et 5 avertissements préexistants. `git diff --check` réussit.
- Aucune opération sur la base de données. Le worker vérifiera le lint. L’enregistrement réel reste à vérifier dans un environnement autorisé.
