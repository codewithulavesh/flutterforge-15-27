import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { toast } from '@/components/ui/toast-events';
import { useProjectStore } from '@/stores/project.store';
import { downloadProjectZip, formatBytes } from '@/utils/exportProject';

export function ExportView() {
  const { currentProject, files } = useProjectStore();
  const [exporting, setExporting] = useState(false);
  if (!currentProject) return null;
  const project = currentProject;

  async function exportProject() {
    setExporting(true);
    try {
      const zip = await downloadProjectZip(project, files);
      toast('success', `Exported ${zip.fileCount} files (${formatBytes(zip.bytes)})`);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  }

  return <section className="engine-preview-empty" aria-label="Source export">
    <h2>Export Flutter source</h2>
    <p>Download your saved project files and run them with your local Flutter SDK.</p>
    <Button onClick={() => void exportProject()} loading={exporting} icon={<Download size={15} />}>
      Download ZIP
    </Button>
  </section>;
}
