import {ArrowUpRight} from "lucide-react";
import ProjectTitle from "./Projecttitle";

// One category tile. The whole card is clickable: the CTA button's ::after
// stretches over the card, so there is a single focusable control.
export default function WorkCard({project, onOpen}) {
    return (
        <article
            className="work-card"
            style={{"--project-accent": project.color}}
        >
            <div className="work-card-top">
                <span className="work-card-number">{project.number}</span>
                <span className="work-card-kicker">{project.category}</span>
            </div>

            <div className="work-card-body">
                <ProjectTitle project={project} />
                <p>{project.description}</p>
            </div>

            <button
                type="button"
                className="work-card-cta"
                onClick={() => onOpen(project)}
                aria-label={`Explore ${project.title} portfolio`}
            >
                <span>Explore portfolio</span>
                <span className="work-card-cta-icon" aria-hidden="true">
                    <ArrowUpRight size={16} />
                </span>
            </button>
        </article>
    );
}
