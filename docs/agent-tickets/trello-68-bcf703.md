# Ticket 58 · Erreurs et chargement des formulaires d’administration

- Branche `agent/trello-batch-20261220-174939-d67945`.
- Les fenêtres de création et de modification des Pokémon, attaques et talents affichent `Loading` pendant l’enregistrement. La fenêtre se ferme après la réussite. En cas d’échec, elle reste ouverte avec les données saisies et un message accessible.
- Les fichiers modifiés sont les six pages concernées dans `src/app/admin/{pokemons,attacks,talents}`, les trois fenêtres et le nouveau composant `SubmissionModal.jsx` dans `src/app/components/modal`, ainsi que `src/app/components/Modal.jsx` et `src/app/components/form/AttackForm.jsx`.
- Vérifications locales réussies sur les six parcours, la validation Pokémon, le chargement, le blocage des doubles envois, les messages d’erreur et la fermeture après réussite avec des réponses simulées. ESLint ciblé relève 0 erreur et 8 avertissements sur des lignes préexistantes. `git diff --check` réussit.
- Aucune opération sur la base de données. Le rendu dans un navigateur reste à vérifier. Le worker effectuera la validation indépendante du lint.
