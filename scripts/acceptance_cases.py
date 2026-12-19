"""Independent expectations for the public fictional CSV. No workbook text or order records."""
from dataclasses import dataclass

DEFAULT = ("2025-09-27", "2025-10-26")
WEEK = ("2025-10-20", "2025-10-26")
AUG = ("2025-08-01", "2025-08-31")
SEP = ("2025-09-01", "2025-09-30")
OCT = ("2025-10-01", "2025-10-27")
SALES, PRODUCTS, RETURNS = "getNetSales", "getProductSales", "getReturns"
REPEAT, RATE = "getRepeatCustomerRate", "getReturnRate"
BEST = [6, 4, 4, 3, 3, 3, 2, 1]
TITLES = ["Fjord Winter Jacket", "Swell Hoodie", "Wayfarer Boots", "Cairn Winter Jacket",
          "Field Hoodie", "Ridge Sweater", "Brook Hoodie", "Cove Rain Jacket"]


@dataclass(frozen=True)
class Case:
    question: str
    tool: str | None
    display: str
    values: list
    args: dict
    labels: tuple = ()
    visible: tuple = ()
    refunds: tuple = ()


def query(dates=DEFAULT, **kwargs):
    return dict(startDate=dates[0], endDate=dates[1], **kwargs)


def best(question):
    return Case(question, PRODUCTS, "bar", BEST, query(), tuple(TITLES))


def unavailable(question):
    return Case(question, None, "message", [], {}, visible=("no advertising spend", "stock levels"))


JACKET = Case("Which winter jackets came back last week?", RETURNS, "bar", [2, 1],
              query(WEEK, product="winter jacket", groupBy="product"),
              ("Fjord Winter Jacket", "Cairn Winter Jacket"), ("$455.00", "$320.00", "$135.00"), (32000, 13500))

# Paraphrases let a fresh clone run the same scenarios without distributing the course file.
CASES = {
    "AQ-01": Case("How much did the online store sell in the last 30 days?", SALES, "number", [143600],
                  query(salesChannel="Online Store"), visible=("$1,436.00", "Online Store")),
    "AQ-02": best("Which products sold best this season?"),
    "AQ-03": Case("Which jackets came back most often last week?", RETURNS, "bar", [2, 1, 1],
                  query(WEEK, category="Jackets", groupBy="product"),
                  ("Fjord Winter Jacket", "Cove Rain Jacket", "Cairn Winter Jacket"), ("$565.00",), (32000, 11000, 13500)),
    "AQ-04": Case("Is our repeat buyer share growing since summer?", REPEAT, "line", [0, 25, 50, 25, 50],
                  query(interval="week")),
    "AQ-05": Case("Show sales and returns for last week's jackets", SALES, "number", [48000],
                  query(WEEK, category="Jackets"), visible=("$480.00",)),
    "AQ-06": Case("Show me the top 5 hoodies for August", PRODUCTS, "table", [3, 2, 1],
                  query(AUG, category="Hoodies", limit=5), ("Swell Hoodie", "Field Hoodie", "Brook Hoodie")),
    "AQ-07": unavailable("Show this month's Meta advertising costs"),
    "AQ-08": Case("Give me an overview of returns", RETURNS, "number", [5], query(), visible=("$660.00",)),
    "AQ-09": Case("How much revenue have we made since Labor Day?", SALES, "number", [209000],
                  query(("2025-09-01", "2025-10-26")), visible=("$2,090.00",)),
    "AQ-10": Case("How many customers purchased twice during October?", REPEAT, "number", [2],
                  query(OCT, ordersPerBuyer=2), visible=("exactly 2 orders",)),
    "AQ-11": best("What's selling right now?"),
    "AQ-12": Case("What is the return rate for boots recently?", RATE, "number", [25],
                  query(category="Boots"), visible=("25%", "1 of 4")),
    "AQ-13": Case("Show recent sales by wk", SALES, "line", [19000, 22000, 13600, 46500, 60300],
                  query(interval="week")),
    "AQ-14": Case("What share of buyers of beanies and scarves are repeat customers lately?", REPEAT,
                  "number", [None], query(categories=["Beanies", "Scarves"]), visible=("N/A", "Beanies", "Scarves")),
    "AQ-15": Case("Which sweaters are our best sellers?", PRODUCTS, "bar", [3],
                  query(category="Sweaters"), ("Ridge Sweater",)),
    "AQ-16": Case("September return reasons for jakets, ranked", RETURNS, "bar", [3, 1],
                  query(SEP, category="Jackets", groupBy="reason"), ("Too small", "Colour")),
    "AQ-17": Case("Compare POS and online sales", SALES, "bar", [143600, 17800],
                  query(groupBy="channel"), ("Online Store", "Point of Sale")),
    "AQ-18": Case("What percentage of customers are repeat buyers?", REPEAT, "number", [30.77],
                  query(), visible=("30.77%", "4 of 13")),
    "AQ-19": Case("How many units have been refunded lately?", RETURNS, "number", [5], query(), visible=("$660.00",)),
    "AQ-20": unavailable("How many fleece vests are still in stock?"),
}

# The multi-measure scenario accepts one correct report of either kind.
JACKET_RETURNS = Case("", RETURNS, "number", [4], query(WEEK, category="Jackets"), visible=("$565.00",))
