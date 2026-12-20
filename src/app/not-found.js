import ErrorPage from './components/ErrorPage';

export default function NotFound() {
  return (
    <ErrorPage
      title="404 — Page introuvable"
      description="Cette page a peut-être été déplacée ou supprimée."
    />
  );
}
