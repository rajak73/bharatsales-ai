import { GuideArticle } from '../GuideArticle';
import { guideBySlug } from '../content';

const guide = guideBySlug('distributor-collections');

export default function Page() {
  return <GuideArticle guide={guide} />;
}
