'use client';

import './globals.scss';
import ErrorPage from './components/ErrorPage';

export default function GlobalError() {
  return (
    <html lang="fr">
      <body>
        <ErrorPage
          title="Une erreur est survenue"
          description="HakaiKousen n’a pas pu s’afficher. Vous pouvez réessayer ou revenir à l’accueil."
          onRetry={() => window.location.reload()}
        />
      </body>
    </html>
  );
}
