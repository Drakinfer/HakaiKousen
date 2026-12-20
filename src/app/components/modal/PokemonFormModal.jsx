'use client';

import SubmissionModal, { FormSubmissionError } from './SubmissionModal';
import PokemonForm from '../form/PokemonForm';

const MAX_FILE_SIZE = 4.5 * 1024 * 1024;
const PICTURES = [
  ['mainPicture', 'principale'],
  ['miniPicture', 'miniature'],
];

export default function PokemonFormModal({
  isOpen,
  onClose,
  mode = 'create',
  initialData = null,
  generations = [],
  types = [],
  pokemons = [],
  talentsRef = [],
  attaquesRef = [],
  competencesRef = [],
  locationsRef = [],
  onSubmit,
}) {
  if (!isOpen) return null;

  const title =
    mode === 'edit' ? 'Modifier un Pokémon' : 'Créer un nouveau Pokémon';

  const handleSubmit = (payload) => {
    const { pokemon } = payload;
    if (!pokemon.name.trim()) {
      throw new FormSubmissionError('Le nom du Pokémon est obligatoire.');
    }
    if (mode === 'create' && (!pokemon.category.trim() || !String(pokemon.dexNumber ?? '').trim())) {
      throw new FormSubmissionError('Renseignez la catégorie et le numéro Pokédex du Pokémon.');
    }
    for (const [field, label] of PICTURES) {
      const file = pokemon[`${field}Type`] === 'file' ? pokemon[`${field}File`] : null;
      if (file?.size > MAX_FILE_SIZE) {
        throw new FormSubmissionError(`L’image ${label} est trop lourde (4,5 Mo maximum).`);
      }
      if (mode === 'create' && !file && !pokemon[field]?.trim()) {
        throw new FormSubmissionError(`Renseignez l’image ${label} du Pokémon.`);
      }
    }
    return onSubmit(payload);
  };

  return (
    <SubmissionModal isOpen={isOpen} onClose={onClose} onSubmit={handleSubmit} title={title} size="xl">
      {(submit, isSubmitting) => (
        <PokemonForm
          mode={mode}
          initialData={initialData}
          generations={generations}
          types={types}
          pokemons={pokemons}
          talentsRef={talentsRef}
          attaquesRef={attaquesRef}
          competencesRef={competencesRef}
          locationsRef={locationsRef}
          onSubmit={submit}
          onCancel={onClose}
          isSubmitting={isSubmitting}
        />
      )}
    </SubmissionModal>
  );
}
