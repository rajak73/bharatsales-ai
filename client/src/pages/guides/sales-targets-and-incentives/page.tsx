import { GuideArticle } from '../GuideArticle';
import { guideBySlug } from '../content';

const guide = guideBySlug('sales-targets-and-incentives');

export default function Page() {
  return <GuideArticle guide={guide} />;
}
