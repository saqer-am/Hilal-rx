import os


# Synthetic role sessions are explicitly enabled only for the test environment.
os.environ["HILAL_ENABLE_DEMO_AUTH"] = "1"
