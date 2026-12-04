import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  title?: string;
  className?: string;
  id?: string;
}

export default function Card({ children, title, className = '', id }: CardProps) {
  return (
    <section id={id} className={`section-card ${className}`}>
      {title && <h2>{title}</h2>}
      <div className="min-w-0 text-sm leading-relaxed text-slate-300">{children}</div>
    </section>
  );
}
