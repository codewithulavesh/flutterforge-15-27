import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ProductReviewSummary } from './ProductReviewSummary';
it('separates a passed build from unverified product behavior and visuals',()=>{
 render(<ProductReviewSummary review={{sourceRevision:'abcdef123456',createdAt:1,compilation:'passed',blockers:[],designSignals:[],testFiles:['test/app_test.dart'],behavior:'requires_review',visual:'requires_review',integrations:'requires_review',nextActions:['Exercise the main journey']}}/>);
 expect(screen.getByText('Passed for this revision')).toBeTruthy();
 expect(screen.getByText('Requires behavior review')).toBeTruthy();
 expect(screen.getByText('Requires visual review')).toBeTruthy();
 expect(screen.getByText('Requires integration review')).toBeTruthy();
});
