'use client';

import { startTransition } from 'react';
import { useRouter } from 'next/navigation';
import ErrorPage from './components/ErrorPage';

export default function Error({ reset }) {
  const router = useRouter();

  function retry() {
    startTransition(() => {
      router.refresh();
      reset();
    });
  }

  return (
    <ErrorPage
      title="Une erreur est survenue"
      description="Cette page n’a pas pu s’afficher. Vous pouvez réessayer ou revenir à l’accueil."
      onRetry={retry}
    />
  );
}
