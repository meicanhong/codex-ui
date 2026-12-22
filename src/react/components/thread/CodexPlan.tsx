import type { CodexTurnPlan } from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import type { CodexUiLabels } from "../../presentation.js";

export type CodexPlanProps = {
  plan: CodexTurnPlan;
  labels?: Partial<CodexUiLabels>;
};

export function CodexPlan({ labels: labelOverrides, plan }: CodexPlanProps) {
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  return (
    <section className="codex-ui-plan">
      <strong>{labels.plan}</strong>
      {plan.explanation ? <p>{plan.explanation}</p> : null}
      <ol>
        {plan.steps.map((step, index) => (
          <li data-status={step.status} key={`${step.step}:${index}`}>
            <span aria-hidden="true" className="codex-ui-plan-dot" />
            {step.step}
          </li>
        ))}
      </ol>
    </section>
  );
}
