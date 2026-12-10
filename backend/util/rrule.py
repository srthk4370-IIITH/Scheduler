from dateutil.rrule import rrulestr

def verify_rule(rule_str: str):
    try:
        rrulestr(rule_str)
        return True
    except Exception as e:
        return False