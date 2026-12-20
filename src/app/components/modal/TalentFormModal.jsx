'use client';

import { useState, useEffect } from 'react';
import SubmissionModal, { FormSubmissionError } from './SubmissionModal';
import TalentForm from '../form/TalentForm';
import { fetchGenerations } from '@/lib/fetch';

export default function TalentFormModal({
  isOpen,
  onClose,
  onSubmit,
  initialTalent = null,
}) {
  const title = initialTalent ? 'Modifier un talent' : 'Créer un talent';
  const [generations, setGenerations] = useState([]);
  const handleSubmit = (payload) => {
    if (!payload.name) {
      throw new FormSubmissionError('Le nom du talent est obligatoire.');
    }
    return onSubmit(payload);
  };

  useEffect(() => {
    if (!isOpen) return;

    const loadGenerations = async () => {
      try {
        let g= await fetchGenerations();
        setGenerations(g)
      } catch (err) {
        console.error(err);
        alert("Erreur lors du chargement des générations");
      }
    };

    loadGenerations();
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <SubmissionModal
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={handleSubmit}
      title={title}
      size="lg"
    >
      {(submit) => (
        <TalentForm
          initialTalent={initialTalent}
          generations={generations}
          onSubmit={submit}
          onCancel={onClose}
        />
      )}
    </SubmissionModal>
  );
}
