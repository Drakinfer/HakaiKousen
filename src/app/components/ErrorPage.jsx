import Link from 'next/link';

export default function ErrorPage({ title, description, onRetry }) {
  return (
    <main lang="fr" className="mx-auto flex w-full max-w-lg flex-col items-center px-4 py-16 text-center">
      <h1 className="text-3xl font-bold text-red-700">{title}</h1>
      <p className="mt-4 text-gray-700">{description}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          href="/"
          prefetch={false}
          className="rounded border border-red-700 bg-red-700 px-4 py-2 text-white hover:bg-red-800"
        >
          Retour à l’accueil
        </Link>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded border border-red-700 px-4 py-2 text-red-700 hover:bg-red-50"
          >
            Réessayer
          </button>
        )}
      </div>
    </main>
  );
}
