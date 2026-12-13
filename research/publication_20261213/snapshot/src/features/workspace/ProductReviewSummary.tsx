import type { ProductReview } from '../../../server/platform/engine/productReview';
export function ProductReviewSummary({ review }: { review: ProductReview }) {
  return <section className="product-review-summary" aria-label="Product delivery evidence">
    <header><strong>Product delivery evidence</strong><span title={review.sourceRevision}>Revision {review.sourceRevision.slice(0, 8)}</span></header>
    <dl>
      <div><dt>Build and automated tests</dt><dd>{review.compilation === 'passed' ? 'Passed for this revision' : review.compilation === 'failed' ? 'Failed' : 'Not verified for this revision'}</dd></div>
      <div><dt>Source blockers</dt><dd>{review.blockers.length ? `${review.blockers.length} found` : 'None detected by source checks'}</dd></div>
      <div><dt>Test files</dt><dd>{review.testFiles.length} found · coverage needs review</dd></div>
      <div><dt>Primary user journey</dt><dd>Requires behavior review</dd></div>
      <div><dt>Phone and desktop design</dt><dd>Requires visual review</dd></div>
      <div><dt>External integrations</dt><dd>Requires integration review</dd></div>
    </dl>
    <p>Source checks and a passing build do not certify product readiness. Review the evidence against your acceptance criteria.</p>
    <details><summary>Review recommendations ({review.nextActions.length})</summary><ul>{review.nextActions.map(action => <li key={action}>{action}</li>)}</ul></details>
    {review.designSignals.length > 0 && <details><summary>Advisory design signals ({review.designSignals.length})</summary><ul>{review.designSignals.map((signal,index) => <li key={index}>{signal.file && <code>{signal.file}: </code>}{signal.message}</li>)}</ul></details>}
  </section>;
}
