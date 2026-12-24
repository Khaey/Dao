"""Garde-fous de la future PROD (#848) : exécutés par backend-verify, sans secret ni réseau."""
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PROD = ROOT / "ops/prod"


class ProdLaunchTest(unittest.TestCase):
    def test_guard_refuses_dev_and_leaked_keys(self):
        run = subprocess.run(["node", "--test", "scripts/tests/prod-guard.test.mjs"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)

    def test_scripts_are_valid_shell(self):
        for script in sorted(PROD.glob("*.sh")):
            self.assertEqual(subprocess.run(["bash", "-n", script]).returncode, 0, script.name)

    def test_territories_are_complete(self):
        sql = (PROD / "data/territories.sql").read_text()
        self.assertEqual(len(set(re.findall(r"'(INS-\d{2})'(?=,')", sql)) | set(re.findall(r"\('(INS-\d{2})'", sql))), 24)

    def test_promotion_only_follows_validated_main(self):
        flows = ROOT / ".github/workflows"
        promote = (flows / "prod-promote.yml").read_text()
        # Automatique depuis la décision d'Ahmed du 24/12/2026, mais seulement après la CI et DEV verts de main.
        self.assertNotRegex(promote, r"(?m)^  (push|schedule|pull_request|pull_request_target):")
        for guard in ('workflows: ["DAO CI and DEV deploy"]', "vars.DAO_PROD_ENABLED == 'true'", "workflow_run.conclusion == 'success'",
                      "workflow_run.event == 'push'", "workflow_run.head_branch == 'main'", "head_repository.full_name == github.repository"):
            self.assertIn(guard, promote)
        self.assertEqual(promote.count("bash ops/prod/admit-sha.sh"), 2)
        self.assertEqual(promote.count("needs.admission.outputs.go == 'true'"), 2)
        self.assertIn("environment: production", promote)
        self.assertIn("ENABLED: ${{ vars.DAO_PROD_ENABLED }}", promote)
        self.assertIn("admit-sha.sh", promote)
        self.assertIn("vars.DAO_PROD_ENABLED == 'true'", (flows / "prod-health.yml").read_text())
        self.assertNotIn("secrets.", (flows / "prod-rehearsal.yml").read_text())

    def test_first_admin_and_reference_never_seed_test_accounts(self):
        for path in (PROD / "data").glob("*.sql"):
            text = path.read_text()
            self.assertNotRegex(text, r"(?i)insert into auth\.", path.name)
            self.assertNotRegex(text, r"[\w.+-]+@[\w-]+\.\w+", path.name)

    def test_target_declares_no_dev_project(self):
        target = json.loads((PROD / "target.json").read_text())
        self.assertFalse(target["rehearsal"])
        self.assertNotEqual(target["supabaseRef"], "nmbpjdltirotoifwuzat")


if __name__ == "__main__":
    unittest.main()
