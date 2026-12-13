import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / ".github/scripts/start-disposable-supabase.sh"

class DisposableSupabaseTests(unittest.TestCase):
    def retryable(self, message):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "start.log"
            path.write_text(message)
            return subprocess.run(["bash", str(SCRIPT), "--classify", str(path)], check=False).returncode == 0

    def test_transient_registry_and_network_only(self):
        for message in ["error from registry: Rate exceeded", "toomanyrequests", "net/http: TLS handshake timeout"]:
            self.assertTrue(self.retryable(message))

    def test_mixed_or_unknown_failure_is_not_retried(self):
        for message in ["SQLSTATE 42P01", "unhealthy", "unknown error", "permission denied",
                        "Rate exceeded\nfailed to bind host port 54324: address already in use",
                        "toomanyrequests\nERROR: migration failed"]:
            self.assertFalse(self.retryable(message))

    def test_shell_syntax(self):
        subprocess.run(["bash", "-n", str(SCRIPT)], check=True)
