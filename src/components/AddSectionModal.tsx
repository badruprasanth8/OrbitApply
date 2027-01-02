import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus } from 'lucide-react';
import type { ResumeSectionKey, ExtraResumeSection } from '../types';
import { ResumeIcon, type ResumeIconName } from './ResumeIcons';

const SECTION_CHOICES: Array<{
  key: ResumeSectionKey;
  title: string;
  icon: ResumeIconName;
  blurb: string;
  sample: { heading: string; subheading: string; date: string; description: string };
}> = [
  {
    key: 'projects',
    title: 'Projects',
    icon: 'projects',
    blurb: 'Side projects, open source & portfolio work',
    sample: { heading: 'Project Name', subheading: 'Tech stack', date: '2024', description: 'What it does and the measurable impact it had.' },
  },
  {
    key: 'certificates',
    title: 'Certifications',
    icon: 'certificates',
    blurb: 'AWS, Azure, GCP, PMP & industry credentials',
    sample: { heading: 'AWS Solutions Architect', subheading: 'Amazon Web Services', date: '2024', description: '' },
  },
  {
    key: 'languages',
    title: 'Languages',
    icon: 'languages',
    blurb: 'Spoken languages with proficiency levels',
    sample: { heading: 'English', subheading: 'Native / Fluent', date: '', description: '' },
  },
  {
    key: 'awards',
    title: 'Awards',
    icon: 'awards',
    blurb: 'Hackathons, recognition & honors',
    sample: { heading: 'Hackathon Winner', subheading: 'Event name', date: '2024', description: '' },
  },
  {
    key: 'interests',
    title: 'Interests',
    icon: 'interests',
    blurb: 'Hobbies & interests that round out your profile',
    sample: { heading: 'Open-source contribution', subheading: '', date: '', description: '' },
  },
  {
    key: 'courses',
    title: 'Courses',
    icon: 'certificates',
    blurb: 'Online courses, bootcamps & continuing education',
    sample: { heading: 'Machine Learning Specialization', subheading: 'Coursera', date: '2024', description: '' },
  },
  {
    key: 'publications',
    title: 'Publications',
    icon: 'publications',
    blurb: 'Papers, articles & conference talks',
    sample: { heading: 'Scaling Distributed Caches', subheading: 'Conference / Journal', date: '2024', description: 'Co-authored paper on cache consistency at scale.' },
  },
  {
    key: 'references',
    title: 'References',
    icon: 'references',
    blurb: 'Professional references with contact details',
    sample: { heading: 'Jane Smith', subheading: 'Engineering Manager, Acme Corp', date: '', description: 'jane@example.com' },
  },
  {
    key: 'custom',
    title: 'Custom Section',
    icon: 'custom',
    blurb: 'Any other section — you choose the title',
    sample: { heading: 'Entry title', subheading: 'Subtitle', date: '', description: 'Details…' },
  },
];

export function AddSectionModal({
  open,
  existingKeys,
  onClose,
  onAdd,
}: {
  open: boolean;
  existingKeys: ResumeSectionKey[];
  onClose: () => void;
  onAdd: (section: ExtraResumeSection) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#0F172A]/20 backdrop-blur-[1px] p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="w-full max-w-lg rounded-t-2xl sm:rounded-lg bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2E8F0]">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">Add Section</h3>
                <p className="text-[11px] text-[#475569]">Extra resume blocks — click to add instantly</p>
              </div>
              <button onClick={onClose} className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F3F5] transition-colors">
                <X size={15} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 p-4">
              {SECTION_CHOICES.map((choice) => {
                const exists = existingKeys.includes(choice.key);
                return (
                  <button
                    key={choice.key}
                    disabled={exists}
                    onClick={() => {
                      onAdd({
                        id: `sec-${choice.key}-${Date.now().toString(36)}`,
                        key: choice.key,
                        title: choice.title,
                        items: [{ id: `it-${Date.now().toString(36)}`, ...choice.sample }],
                      });
                      onClose();
                    }}
                    className={`group text-left rounded-md border p-3.5 transition-all ${
                      exists
                        ? 'border-transparent bg-[#F1F3F5] opacity-40 cursor-not-allowed'
                        : 'border-transparent bg-[#F1F3F5] hover:bg-[#EBF4FF] hover:shadow-[0_0_0_2px_#0052CC]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${exists ? 'bg-[#F1F3F5]' : 'bg-[#EBF4FF]'}`}>
                        <ResumeIcon name={choice.icon} variant="filled" size={16} className={exists ? 'text-[#475569]' : 'text-[#0052CC]'} />
                      </span>
                      {!exists && (
                        <span className="w-5 h-5 rounded-full bg-[#EBF4FF] flex items-center justify-center text-[#0052CC] opacity-0 group-hover:opacity-100 transition-opacity">
                          <Plus size={11} />
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-[#0F172A]">{choice.title}</div>
                    <div className="text-[11px] text-[#475569] mt-0.5 leading-snug">{exists ? 'Already added' : choice.blurb}</div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
