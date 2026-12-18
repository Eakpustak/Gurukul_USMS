import { ImportScreen } from './ImportPage';

/** Library books from an old register: one row per copy, through the usual import. */
export default function BooksImportPage() {
  return <ImportScreen entity="library_books" />;
}
