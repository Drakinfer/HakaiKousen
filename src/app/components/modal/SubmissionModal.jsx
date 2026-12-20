'use client';

import { useRef, useState } from 'react';
import Modal from '../Modal';
import Loading from '../Loading';

export class FormSubmissionError extends Error {}

export function assertFormResponse(response) {
  if (response.ok) return;

  if (response.status === 413) {
    throw new FormSubmissionError('Les images sont trop lourdes. Réduisez leur taille, puis réessayez.');
  }
  if ([400, 422].includes(response.status)) {
    throw new FormSubmissionError('Certaines données sont manquantes ou invalides. Vérifiez les champs du formulaire.');
  }
  if (response.status === 409) {
    throw new FormSubmissionError('Les données sont en conflit avec un enregistrement existant.');
  }
  throw new Error(`Échec de l’enregistrement (HTTP ${response.status})`);
}

export default function SubmissionModal({ onClose, onSubmit, children, ...modalProps }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);

  const handleSubmit = async (payload) => {
    if (submitting.current) return;
    submitting.current = true;
    setError('');
    setIsSubmitting(true);

    try {
      await onSubmit(payload);
      onClose();
    } catch (error) {
      setError(
        error instanceof FormSubmissionError
          ? error.message
          : 'Une erreur est survenue pendant l’enregistrement. Veuillez réessayer.',
      );
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal {...modalProps} onClose={isSubmitting ? undefined : onClose}>
      {error && (
        <p role="alert" className="sticky top-0 z-10 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {isSubmitting && (
        <div role="status" aria-label="Enregistrement en cours">
          <Loading />
        </div>
      )}
      <div hidden={isSubmitting}>
        {children(handleSubmit, isSubmitting)}
      </div>
    </Modal>
  );
}
