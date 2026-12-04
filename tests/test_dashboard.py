import unittest

from main import UsageRecord, get_analytics, get_services, summarize


class DashboardDataTests(unittest.TestCase):
    def test_service_names_are_normalized(self) -> None:
        record = UsageRecord.model_validate({
            "date": "2026-10-01",
            "service": " Payments-API ",
            "region": "ap-south-1",
            "requests": 10,
            "errors": 1,
            "p95_ms": 50,
            "cost_usd": 2.5,
        })
        self.assertEqual(record.service, "payments-api")

    def test_missing_latency_does_not_hide_count_metrics(self) -> None:
        record = UsageRecord.model_validate({
            "date": "2026-10-01",
            "service": "auth-api",
            "region": "ap-south-1",
            "requests": 100,
            "errors": 2,
            "p95_ms": None,
            "cost_usd": 3.0,
        })
        result = summarize([record])
        self.assertEqual(result.requests, 100)
        self.assertEqual(result.errors, 2)
        self.assertIsNone(result.mean_p95_ms)

    def test_service_filter_returns_one_of_eight_services(self) -> None:
        options = get_services()
        result = get_analytics(service="search", region="all", days=30)
        self.assertEqual(len(options["services"]), 8)
        self.assertEqual([item.service for item in result.services], ["search"])
        self.assertGreater(result.summary.requests, 0)


if __name__ == "__main__":
    unittest.main()
