import { GuideArticle } from '../GuideArticle';
import { guideBySlug } from '../content';

const guide = guideBySlug('beat-planning');

export default function Page() {
  return <GuideArticle guide={guide} />;
}
