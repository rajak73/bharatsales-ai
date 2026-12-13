import { GuideArticle } from '../GuideArticle';
import { guideBySlug } from '../content';

const guide = guideBySlug('daily-sales-report-format');

export default function Page() {
  return <GuideArticle guide={guide} />;
}
