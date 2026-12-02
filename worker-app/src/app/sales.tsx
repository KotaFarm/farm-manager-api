import { SalesAndCustomers } from '../components/SalesAndCustomers';
export { PAGE } from '../components/SalesAndCustomers';

/** The Sales tab: sales with totals. New customers can be added from inside the sale form. */
export default function SalesScreen() {
  return <SalesAndCustomers view="sales" />;
}
