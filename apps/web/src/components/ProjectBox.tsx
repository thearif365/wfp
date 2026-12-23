import { useQuery } from '@tanstack/react-query';
import { can } from '@wfp/shared';
import { useState } from 'react';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Project { id: string; name: string }

/**
 * The project filter of a list: a box with every project the reader can see, shown only when there are two or more and no site is picked
 * (a site already names its project). Gives the project picked, the box and its name for the printed heading.
 */
export function useProjectBox(sitePicked: boolean, words: { project: string; allProjects: string } = { project: 'Project', allProjects: 'All projects' }) {
  const { me } = useAuth();
  const [chosen, setChosen] = useState('');
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects'), enabled: !!me && can(me, 'projects') });
  const list = projects.data ?? [];
  const projectId = sitePicked ? '' : chosen;
  const box = !sitePicked && list.length > 1 && (
    <select aria-label={words.project} value={chosen} onChange={(e) => setChosen(e.target.value)}>
      <option value="">{words.allProjects}</option>
      {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
  return { projectId, box, name: list.find((p) => p.id === projectId)?.name };
}
