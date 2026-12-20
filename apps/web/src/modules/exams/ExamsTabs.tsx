import { PageTabs } from '../../lib/PageTabs';

/** Exams | Results | Grading. */
export function ExamsTabs() {
  return (
    <PageTabs
      label="Exams"
      tabs={[
        ['/exams', 'Exams'],
        ['/exams/results', 'Results'],
        ['/exams/grading', 'Grading'],
      ]}
    />
  );
}
