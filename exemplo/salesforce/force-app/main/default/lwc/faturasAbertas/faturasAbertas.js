import { LightningElement, api, wire } from 'lwc';
import abertas from '@salesforce/apex/InvoiceService.abertas';

export default class FaturasAbertas extends LightningElement {
    @api recordId;
    @wire(abertas, { accountId: '$recordId' }) faturas;
}
