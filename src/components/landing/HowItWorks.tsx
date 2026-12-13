import { useRef } from 'react';
import { motion, useReducedMotion, useScroll } from 'motion/react';
import { Link } from 'react-router-dom';

const steps = [
  { title: 'Describe your idea', body: 'Tell FlutterForge who your app is for, which screens it needs, and what people should be able to do.' },
  { title: 'Build and refine with AI', body: 'Generate editable Flutter code. Review the changes and ask the agent to refine the layout, features, and logic.' },
  { title: 'Preview, test, and export', body: 'Try your app in a local preview, check the important flows, and export the Flutter source when you’re ready. Build and publish it using your own tools.' },
];

export function HowItWorks() {
  const stepsRef = useRef<HTMLOListElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: stepsRef, offset: ['start 70%', 'end 40%'] });

  return <section id="features-2" className="lv-how" aria-labelledby="lv-how-title">
    <div className="lv-how-grid">
      <div className="lv-how-intro">
        <h2 id="lv-how-title">How it works</h2>
        <p>Go from prompt to a working Flutter app with a workflow built for speed, clarity, and <strong>real code</strong>.</p>
        <Link className="lv-solid-btn lv-accent-btn" to="/agents">Explore agents</Link>
      </div>
      <div className="lv-steps-wrap">
        <div className="lv-step-line" aria-hidden="true"><motion.i style={{ height: '100%', scaleY: reduced ? 1 : scrollYProgress, transformOrigin: 'top' }} /></div>
        <ol className="lv-steps" ref={stepsRef}>
          {steps.map((step, index) => <li key={step.title} className={index === steps.length - 1 ? 'is-last' : undefined}>
            <span className="lv-step-icon" aria-hidden="true">{index + 1}</span>
            <div><h3>{step.title}</h3><p>{step.body}</p></div>
          </li>)}
        </ol>
      </div>
    </div>
  </section>;
}
