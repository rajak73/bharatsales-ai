import { GuideArticle } from '../GuideArticle';
import { guideBySlug } from '../content';

const guide = guideBySlug('field-staff-attendance');

export default function Page() {
  return <GuideArticle guide={guide} />;
}
