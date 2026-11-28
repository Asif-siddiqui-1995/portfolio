import {useState, lazy, Suspense} from "react";
import {ArrowUpRight, Layers3} from "lucide-react";

import {projects} from "./work/Constants";
import WorkCard from "./work/Workcard";
import "./WorkSection.css";

// Load the portal only when it is needed
const PortfolioPortal = lazy(() => import("./work/Portfolioportal"));

export default function WorkSection() {
    const [openedProject, setOpenedProject] = useState(null);

    return (
        <section className="work-section" id="work">
            <div className="work-container">
                <div className="work-heading">
                    <div className="work-heading-title">
                        <span className="work-eyebrow">
                            <Layers3 size={15} />
                            SELECTED PROJECTS
                        </span>

                        <h2>
                            IDEAS INTO
                            <span> IMPACT.</span>
                        </h2>
                    </div>

                    <p className="work-heading-description">
                        Four creative worlds. One portfolio. Explore the work
                        behind every idea.
                    </p>
                </div>

                {/* All four categories side by side: Brand Identity, Print
                    Work, Hollywood Creative and Software / Web Design. */}
                <div className="work-grid">
                    {projects.map((project) => (
                        <WorkCard
                            key={project.number}
                            project={project}
                            onOpen={setOpenedProject}
                        />
                    ))}
                </div>

                <div className="work-footer">
                    <span>GOOD WORK. GOOD IDEAS. NO LIMITS.</span>

                    <a href="#contact">
                        HAVE A PROJECT IN MIND?
                        <ArrowUpRight size={16} />
                    </a>
                </div>
            </div>

            {openedProject && (
                <Suspense fallback={null}>
                    <PortfolioPortal
                        project={openedProject}
                        onClose={() => setOpenedProject(null)}
                    />
                </Suspense>
            )}
        </section>
    );
}
