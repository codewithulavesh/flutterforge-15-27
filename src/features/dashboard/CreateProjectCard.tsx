import { Plus } from 'lucide-react';

export function CreateProjectCard({ onClick }: { onClick: () => void }) {
  return (
    <div className="project-create">
      <h3><button type="button" onClick={onClick}>
        <span><Plus size={22} aria-hidden /></span> Create new app
      </button></h3>
    </div>
  );
}
